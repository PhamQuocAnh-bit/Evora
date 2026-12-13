//! Gửi email. Dev/demo: SMTP tắt (quy ước dự án – không gửi mail thật) ⇒ chỉ ghi log, email_logs ghi `sent`.
//! SMTP thật (production) bổ sung ở T-311 khi chuyển hẳn email nghiệp vụ khỏi Identity Service.

use async_trait::async_trait;

use crate::ports::Mailer;

pub struct LogMailer;

#[async_trait]
impl Mailer for LogMailer {
    async fn send(&self, to: &str, subject: &str, body: &str) -> Result<(), String> {
        tracing::info!(%to, %subject, body_chars = body.chars().count(), "email (dev – SMTP tắt, chỉ ghi log, không gửi)");
        Ok(())
    }
}
