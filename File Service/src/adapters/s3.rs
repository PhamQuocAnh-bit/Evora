//! Adapter kho đối tượng tương thích S3 (MinIO khi dev/demo; AWS S3 / Cloudflare R2 khi production – chỉ đổi cấu hình).
//! Mọi lời gọi (kể cả của chính service) đều dùng URL ký sẵn SigV4 kiểu path-style: `{endpoint}/{bucket}/{key}`.

use std::time::Duration;

use base64::Engine;
use chrono::Utc;
use md5::{Digest, Md5};
use reqwest::{Client, StatusCode, Url};

use super::sigv4::{Credentials, Presign, presign_query};
use crate::{domain::FileError, ports::Storage};

pub struct S3Config {
    /// Địa chỉ service tự gọi, vd. http://127.0.0.1:9000
    pub endpoint: String,
    /// Địa chỉ trình duyệt dùng trong URL ký sẵn (có thể khác endpoint khi chạy sau proxy/CDN)
    pub public_endpoint: String,
    pub bucket: String,
    pub credentials: Credentials,
    /// minio | s3 (ghi vào files.storage_provider)
    pub provider: &'static str,
}

pub struct S3Storage {
    config: S3Config,
    http: Client,
}

/// Thời hạn URL ký sẵn dùng nội bộ giữa File Service và kho
const INTERNAL_TTL: u64 = 60;

impl S3Storage {
    pub fn new(config: S3Config) -> Result<Self, String> {
        for endpoint in [&config.endpoint, &config.public_endpoint] {
            let url = Url::parse(endpoint).map_err(|_| format!("S3 endpoint không hợp lệ: {endpoint}"))?;
            if url.host_str().is_none() || url.path() != "/" || url.query().is_some() {
                return Err(format!("S3 endpoint phải dạng scheme://host[:port]: {endpoint}"));
            }
        }
        if config.bucket.is_empty() || !config.bucket.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') {
            return Err("S3_BUCKET chỉ gồm a-z 0-9 -".into());
        }
        let http = Client::builder().timeout(Duration::from_secs(30)).build().map_err(|e| e.to_string())?;
        Ok(Self { config, http })
    }

    /// URL đầy đủ đã ký. `object` rỗng = thao tác trên bucket.
    fn url(&self, public: bool, method: &str, object: &str, query: Vec<(String, String)>, headers: Vec<(String, String)>, ttl: u64) -> String {
        let endpoint = if public { &self.config.public_endpoint } else { &self.config.endpoint };
        let parsed = Url::parse(endpoint).expect("đã kiểm khi khởi tạo");
        let host = match parsed.port() {
            Some(port) => format!("{}:{port}", parsed.host_str().unwrap_or_default()),
            None => parsed.host_str().unwrap_or_default().to_owned(),
        };
        let path = if object.is_empty() { format!("/{}", self.config.bucket) } else { format!("/{}/{object}", self.config.bucket) };
        let signed = presign_query(&self.config.credentials, &Presign { method, host: &host, path: &path, query, headers, expires_secs: ttl, at: Utc::now() });
        let encoded_path = percent_encoding::utf8_percent_encode(&path, super::sigv4::PATH).to_string();
        format!("{}://{host}{encoded_path}?{signed}", parsed.scheme())
    }

    async fn send(&self, request: reqwest::RequestBuilder) -> Result<reqwest::Response, FileError> {
        request.send().await.map_err(|error| {
            tracing::error!(%error, "không kết nối được kho lưu trữ");
            FileError::Unavailable
        })
    }

    /// Chuẩn bị bucket khi khởi động: tạo nếu chưa có (mặc định private), bật versioning, mã hóa phía server (SSE),
    /// lifecycle xóa `incoming/` sau 1 ngày. Lỗi cấu hình phụ chỉ cảnh báo; không tạo được bucket thì dừng.
    pub async fn ensure_bucket(&self) -> Result<(), String> {
        let head = self.send(self.http.head(self.url(false, "HEAD", "", vec![], vec![], INTERNAL_TTL))).await.map_err(|e| e.to_string())?;
        match head.status() {
            status if status.is_success() => {}
            StatusCode::NOT_FOUND => {
                let created = self.send(self.http.put(self.url(false, "PUT", "", vec![], vec![], INTERNAL_TTL))).await.map_err(|e| e.to_string())?;
                if !created.status().is_success() {
                    return Err(format!("không tạo được bucket {}: HTTP {}", self.config.bucket, created.status()));
                }
                tracing::info!(bucket = %self.config.bucket, "đã tạo bucket private");
            }
            status => return Err(format!("không truy cập được bucket {}: HTTP {status} (sai khóa truy cập?)", self.config.bucket)),
        }
        let settings = [
            ("versioning", r#"<VersioningConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Status>Enabled</Status></VersioningConfiguration>"#),
            ("encryption", r#"<ServerSideEncryptionConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Rule><ApplyServerSideEncryptionByDefault><SSEAlgorithm>AES256</SSEAlgorithm></ApplyServerSideEncryptionByDefault></Rule></ServerSideEncryptionConfiguration>"#),
            ("lifecycle", r#"<LifecycleConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Rule><ID>evora-incoming</ID><Filter><Prefix>incoming/</Prefix></Filter><Status>Enabled</Status><Expiration><Days>1</Days></Expiration><NoncurrentVersionExpiration><NoncurrentDays>1</NoncurrentDays></NoncurrentVersionExpiration></Rule></LifecycleConfiguration>"#),
        ];
        for (name, body) in settings {
            let md5 = base64::engine::general_purpose::STANDARD.encode(Md5::digest(body.as_bytes()));
            let url = self.url(false, "PUT", "", vec![(name.into(), String::new())], vec![], INTERNAL_TTL);
            match self.send(self.http.put(url).header("content-md5", md5).body(body)).await {
                Ok(response) if response.status().is_success() => tracing::info!(setting = name, "đã cấu hình bucket"),
                Ok(response) => tracing::warn!(setting = name, status = %response.status(), "kho không nhận cấu hình bucket (MinIO cần KMS cho SSE)"),
                Err(_) => tracing::warn!(setting = name, "không cấu hình được bucket"),
            }
        }
        Ok(())
    }
}

#[async_trait::async_trait]
impl Storage for S3Storage {
    fn provider(&self) -> &'static str {
        self.config.provider
    }

    fn presign_put(&self, key: &str, content_type: &str, size: u64, ttl: Duration) -> Result<String, FileError> {
        let headers = vec![("content-type".into(), content_type.into()), ("content-length".into(), size.to_string())];
        Ok(self.url(true, "PUT", key, vec![], headers, ttl.as_secs()))
    }

    fn presign_get(&self, key: &str, disposition: &str, content_type: &str, ttl: Duration) -> Result<String, FileError> {
        let query = vec![("response-content-disposition".into(), disposition.into()), ("response-content-type".into(), content_type.into())];
        Ok(self.url(true, "GET", key, query, vec![], ttl.as_secs()))
    }

    async fn read(&self, key: &str, max_bytes: u64) -> Result<Option<Vec<u8>>, FileError> {
        let mut response = self.send(self.http.get(self.url(false, "GET", key, vec![], vec![], INTERNAL_TTL))).await?;
        match response.status() {
            StatusCode::NOT_FOUND => return Ok(None),
            status if !status.is_success() => {
                tracing::error!(%status, "kho trả lỗi khi đọc tệp");
                return Err(FileError::Unavailable);
            }
            _ => {}
        }
        if response.content_length().is_some_and(|len| len > max_bytes) {
            return Err(FileError::TooLarge);
        }
        // Đọc từng phần để dừng sớm khi vượt giới hạn (không tin Content-Length)
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| FileError::Unavailable)? {
            if bytes.len() as u64 + chunk.len() as u64 > max_bytes {
                return Err(FileError::TooLarge);
            }
            bytes.extend_from_slice(&chunk);
        }
        Ok(Some(bytes))
    }

    async fn write(&self, key: &str, content_type: &str, bytes: Vec<u8>) -> Result<(), FileError> {
        let headers = vec![("content-type".into(), content_type.into()), ("content-length".into(), bytes.len().to_string())];
        let url = self.url(false, "PUT", key, vec![], headers, INTERNAL_TTL);
        let response = self.send(self.http.put(url).header("content-type", content_type).body(bytes)).await?;
        if response.status().is_success() {
            Ok(())
        } else {
            tracing::error!(status = %response.status(), "kho không nhận tệp");
            Err(FileError::Unavailable)
        }
    }

    async fn delete(&self, key: &str) -> Result<(), FileError> {
        let response = self.send(self.http.delete(self.url(false, "DELETE", key, vec![], vec![], INTERNAL_TTL))).await?;
        if response.status().is_success() || response.status() == StatusCode::NOT_FOUND {
            Ok(())
        } else {
            Err(FileError::Unavailable)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn storage(public: &str) -> S3Storage {
        S3Storage::new(S3Config {
            endpoint: "http://127.0.0.1:9000".into(),
            public_endpoint: public.into(),
            bucket: "evora-files".into(),
            credentials: Credentials { access_key: "evora".into(), secret_key: "secret-secret".into(), region: "us-east-1".into() },
            provider: "minio",
        })
        .unwrap()
    }

    #[test]
    fn presigned_urls_use_public_endpoint_and_sign_size_and_type() {
        let s3 = storage("http://localhost:9000");
        let put = s3.presign_put("incoming/dev/abc", "application/pdf", 123, Duration::from_secs(300)).unwrap();
        assert!(put.starts_with("http://localhost:9000/evora-files/incoming/dev/abc?"), "{put}");
        assert!(put.contains("X-Amz-Expires=300"));
        assert!(put.contains("X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost"));
        let get = s3.presign_get("dev/2026/11/abc.pdf", "attachment; filename=\"a.pdf\"", "application/pdf", Duration::from_secs(300)).unwrap();
        assert!(get.contains("response-content-disposition=attachment"));
        assert!(get.contains("X-Amz-SignedHeaders=host"));
    }

    #[test]
    fn rejects_bad_configuration() {
        let bad = |endpoint: &str, bucket: &str| {
            S3Storage::new(S3Config {
                endpoint: endpoint.into(),
                public_endpoint: "http://localhost:9000".into(),
                bucket: bucket.into(),
                credentials: Credentials { access_key: "a".into(), secret_key: "b".into(), region: "us-east-1".into() },
                provider: "minio",
            })
            .is_err()
        };
        assert!(bad("http://127.0.0.1:9000/path", "evora-files"));
        assert!(bad("not a url", "evora-files"));
        assert!(bad("http://127.0.0.1:9000", "Evora_Files"));
        assert!(!bad("http://127.0.0.1:9000", "evora-files"));
    }
}
