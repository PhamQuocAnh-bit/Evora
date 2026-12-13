use std::{io::Write, path::PathBuf, sync::Arc, time::Duration};

use async_trait::async_trait;
use base64::{Engine, engine::general_purpose::STANDARD as B64};
use tokio::{
    io::{AsyncBufRead, AsyncBufReadExt, AsyncWrite, AsyncWriteExt, BufReader},
    net::TcpStream,
};
use tokio_rustls::{
    TlsConnector,
    rustls::{ClientConfig, RootCertStore, crypto::ring, pki_types::ServerName},
};

use crate::auth::{
    domain::{AuthError, OTP_TTL_MINUTES, OtpPurpose},
    ports::OtpSender,
};

/// Cấu hình máy chủ gửi mail. Gmail: smtp.gmail.com, cổng 465, mật khẩu ứng dụng (App Password).
#[derive(Clone)]
pub struct SmtpConfig {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: String,
    pub from_email: String,
    pub from_name: String,
}

/// SMTP client tối giản: cổng 465 dùng TLS ngay từ đầu, cổng khác dùng STARTTLS. Luôn mã hóa và xác thực.
pub struct SmtpMailer {
    config: SmtpConfig,
    tls: TlsConnector,
}

impl SmtpMailer {
    pub fn new(config: SmtpConfig) -> Result<Self, String> {
        let mut roots = RootCertStore::empty();
        roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let tls = ClientConfig::builder_with_provider(Arc::new(ring::default_provider()))
            .with_safe_default_protocol_versions()
            .map_err(|error| format!("TLS config: {error}"))?
            .with_root_certificates(roots)
            .with_no_client_auth();
        Ok(Self { config, tls: TlsConnector::from(Arc::new(tls)) })
    }

    pub async fn send(&self, to: &str, subject: &str, body: &str) -> Result<(), String> {
        // Chặn chèn header (CR/LF) qua địa chỉ người nhận
        if to.chars().any(|c| c.is_control() || c.is_whitespace() || matches!(c, '<' | '>')) {
            return Err("recipient address contains forbidden characters".into());
        }
        let message = self.message(to, subject, body);
        tokio::time::timeout(Duration::from_secs(20), self.deliver(to, &message))
            .await
            .map_err(|_| "SMTP timed out".to_owned())?
    }

    async fn deliver(&self, to: &str, message: &str) -> Result<(), String> {
        let host = self.config.host.as_str();
        let name = ServerName::try_from(host.to_owned()).map_err(|_| format!("invalid SMTP host {host}"))?;
        let tcp = TcpStream::connect((host, self.config.port)).await.map_err(|error| format!("connect: {error}"))?;
        if self.config.port == 465 {
            let tls = self.tls.connect(name, tcp).await.map_err(|error| format!("TLS: {error}"))?;
            let mut stream = BufReader::new(tls);
            expect_reply(&mut stream, 220, "greeting").await?;
            self.session(&mut stream, to, message).await
        } else {
            let mut plain = BufReader::new(tcp);
            expect_reply(&mut plain, 220, "greeting").await?;
            command(&mut plain, "EHLO evora.local", 250, "EHLO").await?;
            command(&mut plain, "STARTTLS", 220, "STARTTLS").await?;
            let tls = self.tls.connect(name, plain.into_inner()).await.map_err(|error| format!("TLS: {error}"))?;
            self.session(&mut BufReader::new(tls), to, message).await
        }
    }

    async fn session<S: AsyncBufRead + AsyncWrite + Unpin>(&self, stream: &mut S, to: &str, message: &str) -> Result<(), String> {
        command(stream, "EHLO evora.local", 250, "EHLO").await?;
        command(stream, "AUTH LOGIN", 334, "AUTH").await?;
        command(stream, &B64.encode(&self.config.username), 334, "AUTH username").await?;
        // Nhãn lỗi không chứa mật khẩu
        command(stream, &B64.encode(&self.config.password), 235, "AUTH password").await?;
        command(stream, &format!("MAIL FROM:<{}>", self.config.from_email), 250, "MAIL FROM").await?;
        command(stream, &format!("RCPT TO:<{to}>"), 250, "RCPT TO").await?;
        command(stream, "DATA", 354, "DATA").await?;
        // Thân thư mã hóa base64 nên không có dòng bắt đầu bằng "." – không cần dot-stuffing
        command(stream, &format!("{message}\r\n."), 250, "message").await?;
        let _ = command(stream, "QUIT", 221, "QUIT").await;
        Ok(())
    }

    fn message(&self, to: &str, subject: &str, body: &str) -> String {
        let encoded = B64.encode(body.as_bytes());
        let wrapped = encoded.as_bytes().chunks(76).map(|line| std::str::from_utf8(line).unwrap_or_default()).collect::<Vec<_>>().join("\r\n");
        let domain = self.config.from_email.split('@').nth(1).unwrap_or("localhost");
        format!(
            "From: =?UTF-8?B?{name}?= <{from}>\r\nTo: <{to}>\r\nSubject: =?UTF-8?B?{subject}?=\r\nDate: {date}\r\nMessage-ID: <{id}@{domain}>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n{wrapped}",
            name = B64.encode(&self.config.from_name),
            from = self.config.from_email,
            subject = B64.encode(subject),
            date = chrono::Utc::now().to_rfc2822(),
            id = uuid::Uuid::new_v4(),
        )
    }
}

async fn read_reply<S: AsyncBufRead + Unpin>(stream: &mut S) -> Result<(u16, String), String> {
    let mut text = String::new();
    loop {
        let mut line = String::new();
        if stream.read_line(&mut line).await.map_err(|error| format!("read: {error}"))? == 0 {
            return Err("SMTP server closed the connection".into());
        }
        text.push_str(&line);
        // Phản hồi nhiều dòng dạng "250-...", dòng cuối dạng "250 ..."
        if line.len() < 4 || line.as_bytes()[3] == b' ' {
            let code = line.get(..3).and_then(|code| code.parse().ok()).ok_or_else(|| format!("bad SMTP reply: {}", text.trim()))?;
            return Ok((code, text));
        }
    }
}

async fn expect_reply<S: AsyncBufRead + Unpin>(stream: &mut S, expected: u16, label: &str) -> Result<(), String> {
    let (code, text) = read_reply(stream).await?;
    if code == expected { Ok(()) } else { Err(format!("{label}: {}", text.trim())) }
}

async fn command<S: AsyncBufRead + AsyncWrite + Unpin>(stream: &mut S, line: &str, expected: u16, label: &str) -> Result<(), String> {
    stream.write_all(line.as_bytes()).await.map_err(|error| format!("write: {error}"))?;
    stream.write_all(b"\r\n").await.map_err(|error| format!("write: {error}"))?;
    stream.flush().await.map_err(|error| format!("write: {error}"))?;
    // RCPT TO có thể trả 251 (chuyển tiếp) – vẫn là thành công
    let (code, text) = read_reply(stream).await?;
    if code == expected || (expected == 250 && code == 251) { Ok(()) } else { Err(format!("{label}: {}", text.trim())) }
}

/// Gửi OTP: qua SMTP khi đã cấu hình; môi trường dev ghi thêm mã ra log và/hoặc file
/// (`OTP_DEV_LOG`, `OTP_DEV_FILE`) để thử giao diện và chạy kiểm thử tự động không cần hộp thư.
pub struct OtpMailer {
    pub smtp: Option<SmtpMailer>,
    pub dev_log: bool,
    pub dev_file: Option<PathBuf>,
}

impl OtpMailer {
    fn content(purpose: OtpPurpose, otp: &str) -> (&'static str, String) {
        let (subject, action) = match purpose {
            OtpPurpose::Register => ("Mã xác thực đăng ký tài khoản Evora", "đăng ký tài khoản Evora"),
            OtpPurpose::ResetPassword => ("Mã đặt lại mật khẩu Evora", "đặt lại mật khẩu tài khoản Evora"),
            OtpPurpose::ChangeEmail => ("Mã xác nhận đổi email Evora", "xác nhận dùng địa chỉ này làm email tài khoản Evora"),
            OtpPurpose::ChangePassword => ("Mã xác nhận đổi mật khẩu Evora", "xác nhận đổi mật khẩu tài khoản Evora"),
        };
        let body = format!(
            "Xin chào,\n\nMã xác thực để {action} của bạn là:\n\n    {otp}\n\nMã có hiệu lực trong {OTP_TTL_MINUTES} phút và chỉ dùng được một lần.\nKhông chia sẻ mã này với bất kỳ ai, kể cả nhân viên Evora.\n\nNếu bạn không thực hiện yêu cầu này, hãy bỏ qua email.\n\nEvora – Quản lý tổ chức sự kiện"
        );
        (subject, body)
    }

    fn write_dev_file(path: &PathBuf, email: &str, otp: &str, purpose: OtpPurpose) {
        let line = format!("{}\t{}\t{}\t{}\n", chrono::Utc::now().to_rfc3339(), purpose.as_str(), email, otp);
        let written = std::fs::OpenOptions::new().create(true).append(true).open(path).and_then(|mut file| file.write_all(line.as_bytes()));
        if let Err(error) = written {
            tracing::warn!(%error, path = %path.display(), "cannot write dev OTP file");
        }
    }
}

#[async_trait]
impl OtpSender for OtpMailer {
    fn delivers_email(&self) -> bool {
        self.smtp.is_some()
    }

    async fn send_notice(&self, email: &str, subject: &str, body: &str) -> Result<(), AuthError> {
        if self.dev_log {
            tracing::info!(%email, %subject, "notice email");
        }
        match &self.smtp {
            Some(smtp) => smtp.send(email, subject, body).await.map_err(|error| {
                tracing::error!(%error, "sending notice email failed");
                AuthError::EmailDeliveryFailed
            }),
            None => Ok(()),
        }
    }

    async fn send_otp(&self, email: &str, otp: &str, purpose: OtpPurpose) -> Result<(), AuthError> {
        if self.dev_log {
            tracing::warn!(%email, %otp, purpose = purpose.as_str(), "DEV ONLY: verification code (never enable OTP_DEV_LOG in production)");
        }
        if let Some(path) = &self.dev_file {
            Self::write_dev_file(path, email, otp, purpose);
        }
        match &self.smtp {
            Some(smtp) => {
                let (subject, body) = Self::content(purpose, otp);
                smtp.send(email, subject, &body).await.map_err(|error| {
                    tracing::error!(%error, purpose = purpose.as_str(), "sending OTP email failed");
                    AuthError::EmailDeliveryFailed
                })?;
                tracing::info!(purpose = purpose.as_str(), "OTP email sent");
                Ok(())
            }
            None if self.dev_log || self.dev_file.is_some() => Ok(()),
            None => {
                tracing::error!("SMTP is not configured: OTP email cannot be delivered");
                Err(AuthError::EmailDeliveryFailed)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mailer() -> SmtpMailer {
        SmtpMailer::new(SmtpConfig {
            host: "smtp.example.com".into(),
            port: 465,
            username: "user".into(),
            password: "secret".into(),
            from_email: "no-reply@evora.vn".into(),
            from_name: "Evora".into(),
        })
        .unwrap()
    }

    #[test]
    fn message_has_encoded_utf8_headers_and_base64_body() {
        let message = mailer().message("khach@example.com", "Mã xác thực", "Mã của bạn: 123456");
        assert!(message.contains("To: <khach@example.com>\r\n"));
        assert!(message.contains(&format!("Subject: =?UTF-8?B?{}?=", B64.encode("Mã xác thực"))));
        assert!(message.contains("Content-Transfer-Encoding: base64"));
        let body = message.split("\r\n\r\n").nth(1).unwrap().replace("\r\n", "");
        assert_eq!(String::from_utf8(B64.decode(body).unwrap()).unwrap(), "Mã của bạn: 123456");
        assert!(!message.contains("secret"), "password never appears in the message");
    }

    #[tokio::test]
    async fn rejects_header_injection_in_recipient() {
        let error = mailer().send("a@b.co\r\nBcc: victim@example.com", "x", "y").await.unwrap_err();
        assert!(error.contains("forbidden"));
    }

    #[tokio::test]
    async fn reads_multiline_smtp_replies() {
        let mut input: &[u8] = b"250-smtp.example.com\r\n250-AUTH LOGIN\r\n250 OK\r\n";
        let (code, text) = read_reply(&mut input).await.unwrap();
        assert_eq!(code, 250);
        assert!(text.contains("AUTH LOGIN"));
    }

    #[tokio::test]
    async fn dev_file_records_code_and_purpose() {
        let path = std::env::temp_dir().join(format!("otp-{}.log", uuid::Uuid::new_v4()));
        let sender = OtpMailer { smtp: None, dev_log: false, dev_file: Some(path.clone()) };
        sender.send_otp("khach@example.com", "654321", OtpPurpose::Register).await.unwrap();
        let content = std::fs::read_to_string(&path).unwrap();
        let _ = std::fs::remove_file(&path);
        assert!(content.ends_with("\tregister\tkhach@example.com\t654321\n"));
    }

    #[tokio::test]
    async fn without_smtp_or_dev_output_delivery_fails() {
        let sender = OtpMailer { smtp: None, dev_log: false, dev_file: None };
        assert_eq!(sender.send_otp("a@b.co", "123456", OtpPurpose::Register).await.unwrap_err(), AuthError::EmailDeliveryFailed);
    }
}
