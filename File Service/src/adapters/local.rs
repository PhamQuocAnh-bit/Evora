//! Kho `local` – mặc định khi dev/demo (chủ đồ án chốt 06/11: không dùng Docker/MinIO trên máy này).
//! Tệp nằm dưới một thư mục gốc (vd. `.build/file-storage`), khóa do máy chủ sinh. Thay presigned URL của S3 bằng
//! URL ký ngắn hạn do chính File Service phục vụ: `/files/{id}/content?exp=&sig=`, chữ ký HMAC-SHA256(id|method|exp).
//! Front-end không phân biệt local hay S3: cùng luồng upload-intent → PUT upload_url → complete → GET download URL.

use std::{
    path::{Component, Path, PathBuf},
    time::Duration,
};

use chrono::Utc;
use hmac::{Hmac, Mac};
use sha2::Sha256;
use uuid::Uuid;

use crate::{domain::FileError, ports::Storage};

/// Ký / kiểm URL nội dung. Secret riêng (FILE_URL_SECRET), không dùng chung với JWT.
pub struct UrlSigner {
    secret: Vec<u8>,
}

impl UrlSigner {
    pub fn new(secret: &str) -> Result<Self, String> {
        if secret.len() < 32 {
            return Err("FILE_URL_SECRET phải có ít nhất 32 ký tự".into());
        }
        Ok(Self { secret: secret.as_bytes().to_vec() })
    }

    fn mac(&self, id: Uuid, method: &str, exp: i64) -> Hmac<Sha256> {
        let mut mac = Hmac::<Sha256>::new_from_slice(&self.secret).expect("HMAC nhận khóa mọi độ dài");
        mac.update(format!("{id}|{method}|{exp}").as_bytes());
        mac
    }

    pub fn sign(&self, id: Uuid, method: &str, exp: i64) -> String {
        hex::encode(self.mac(id, method, exp).finalize().into_bytes())
    }

    /// Chữ ký sai, sai phương thức hoặc hết hạn → Forbidden. So sánh hằng thời gian (`verify_slice`).
    pub fn verify(&self, id: Uuid, method: &str, exp: i64, sig: &str, now: i64) -> Result<(), FileError> {
        if exp < now {
            return Err(FileError::Forbidden);
        }
        let bytes = hex::decode(sig).map_err(|_| FileError::Forbidden)?;
        self.mac(id, method, exp).verify_slice(&bytes).map_err(|_| FileError::Forbidden)
    }
}

pub struct LocalStorage {
    root: PathBuf,
    /// Tiền tố URL trình duyệt dùng, vd. `/api/files` (qua proxy Vite / Kong) – không có '/' cuối
    public_base: String,
    signer: UrlSigner,
}

/// Ghép khóa vào thư mục gốc; mỗi đoạn chỉ gồm a-z A-Z 0-9 . _ - và không phải `.`/`..` ⇒ không thể thoát khỏi gốc
pub fn safe_path(root: &Path, key: &str) -> Result<PathBuf, FileError> {
    let segment_ok = |s: &str| !s.is_empty() && s != "." && s != ".." && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
    if key.is_empty() || key.len() > 300 || !key.split('/').all(segment_ok) {
        return Err(FileError::Internal);
    }
    let path = root.join(key);
    // Phòng thủ thêm: mọi thành phần sau gốc đều là tên thường
    if !path.strip_prefix(root).map(|rest| rest.components().all(|c| matches!(c, Component::Normal(_)))).unwrap_or(false) {
        return Err(FileError::Internal);
    }
    Ok(path)
}

/// Khóa có dạng `.../{uuid}` hoặc `.../{uuid}.{ext}` – lấy id để ký URL
fn id_of(key: &str) -> Result<Uuid, FileError> {
    let last = key.rsplit('/').next().unwrap_or_default();
    Uuid::parse_str(last.split('.').next().unwrap_or_default()).map_err(|_| FileError::Internal)
}

fn io(error: std::io::Error) -> FileError {
    tracing::error!(%error, "lỗi đọc/ghi kho local");
    FileError::Unavailable
}

impl LocalStorage {
    pub fn new(root: PathBuf, public_base: &str, signer: UrlSigner) -> Result<Self, String> {
        std::fs::create_dir_all(&root).map_err(|e| format!("không tạo được FILE_STORAGE_ROOT {}: {e}", root.display()))?;
        let root = root.canonicalize().map_err(|e| e.to_string())?;
        Ok(Self { root, public_base: public_base.trim_end_matches('/').to_owned(), signer })
    }

    pub fn signer(&self) -> &UrlSigner {
        &self.signer
    }

    fn signed_url(&self, key: &str, method: &str, ttl: Duration) -> Result<String, FileError> {
        let id = id_of(key)?;
        let exp = Utc::now().timestamp() + ttl.as_secs() as i64;
        Ok(format!("{}/{id}/content?exp={exp}&sig={}", self.public_base, self.signer.sign(id, method, exp)))
    }
}

#[async_trait::async_trait]
impl Storage for LocalStorage {
    fn provider(&self) -> &'static str {
        "local"
    }

    fn presign_put(&self, key: &str, _: &str, _: u64, ttl: Duration) -> Result<String, FileError> {
        // Content-Type và kích thước do handler đối chiếu với bản ghi khi nhận tệp
        self.signed_url(key, "PUT", ttl)
    }

    fn presign_get(&self, key: &str, _: &str, _: &str, ttl: Duration) -> Result<String, FileError> {
        self.signed_url(key, "GET", ttl)
    }

    async fn read(&self, key: &str, max_bytes: u64) -> Result<Option<Vec<u8>>, FileError> {
        let path = safe_path(&self.root, key)?;
        match tokio::fs::metadata(&path).await {
            Ok(meta) if meta.len() > max_bytes => Err(FileError::TooLarge),
            Ok(_) => tokio::fs::read(&path).await.map(Some).map_err(io),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(io(error)),
        }
    }

    async fn write(&self, key: &str, _: &str, bytes: Vec<u8>) -> Result<(), FileError> {
        let path = safe_path(&self.root, key)?;
        if let Some(parent) = path.parent() {
            tokio::fs::create_dir_all(parent).await.map_err(io)?;
        }
        // Ghi tệp tạm rồi đổi tên: người đọc không bao giờ thấy tệp ghi dở
        let partial = path.with_extension(format!("part-{}", Uuid::new_v4().simple()));
        tokio::fs::write(&partial, &bytes).await.map_err(io)?;
        if let Err(error) = tokio::fs::rename(&partial, &path).await {
            let _ = tokio::fs::remove_file(&partial).await;
            return Err(io(error));
        }
        Ok(())
    }

    async fn delete(&self, key: &str) -> Result<(), FileError> {
        match tokio::fs::remove_file(safe_path(&self.root, key)?).await {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(io(error)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECRET: &str = "0123456789abcdef0123456789abcdef";

    #[test]
    fn signature_is_bound_to_id_method_and_expiry() {
        let signer = UrlSigner::new(SECRET).unwrap();
        let id = Uuid::new_v4();
        let now = 1_800_000_000;
        let sig = signer.sign(id, "PUT", now + 300);
        assert_eq!(signer.verify(id, "PUT", now + 300, &sig, now), Ok(()));
        // Sai phương thức, sai id, sửa hạn, chữ ký hỏng / không phải hex, hết hạn → 403
        assert_eq!(signer.verify(id, "GET", now + 300, &sig, now), Err(FileError::Forbidden));
        assert_eq!(signer.verify(Uuid::new_v4(), "PUT", now + 300, &sig, now), Err(FileError::Forbidden));
        assert_eq!(signer.verify(id, "PUT", now + 3000, &sig, now), Err(FileError::Forbidden));
        assert_eq!(signer.verify(id, "PUT", now + 300, &sig[..62], now), Err(FileError::Forbidden));
        assert_eq!(signer.verify(id, "PUT", now + 300, "zz", now), Err(FileError::Forbidden));
        assert_eq!(signer.verify(id, "PUT", now + 300, &sig, now + 301), Err(FileError::Forbidden));
        // Secret khác không giả được chữ ký
        let other = UrlSigner::new("another-secret-another-secret-12").unwrap();
        assert_eq!(other.verify(id, "PUT", now + 300, &sig, now), Err(FileError::Forbidden));
        assert!(UrlSigner::new("short").is_err());
    }

    #[test]
    fn paths_never_escape_the_root() {
        let root = Path::new("/data/files");
        assert!(safe_path(root, "dev/2026/11/7c9e6679-7425-40de-944b-e07fc1f90ae7.pdf").is_ok());
        assert!(safe_path(root, "incoming/dev/7c9e6679-7425-40de-944b-e07fc1f90ae7").is_ok());
        for bad in ["../x", "dev/../../etc/passwd", "/etc/passwd", "dev//x", "dev/./x", "dev\\..\\x", "C:/x", "dev/x y", "", "dev/%2e%2e/x"] {
            assert!(safe_path(root, bad).is_err(), "{bad}");
        }
    }

    #[tokio::test]
    async fn round_trip_and_signed_urls() {
        let root = std::env::temp_dir().join(format!("evora-file-test-{}", Uuid::new_v4()));
        let storage = LocalStorage::new(root.clone(), "/api/files/", UrlSigner::new(SECRET).unwrap()).unwrap();
        let id = Uuid::new_v4();
        let key = format!("incoming/test/{id}");
        assert_eq!(storage.read(&key, 10).await, Ok(None));
        storage.write(&key, "application/pdf", b"%PDF-1.7".to_vec()).await.unwrap();
        assert_eq!(storage.read(&key, 100).await, Ok(Some(b"%PDF-1.7".to_vec())));
        assert_eq!(storage.read(&key, 3).await, Err(FileError::TooLarge));
        storage.delete(&key).await.unwrap();
        storage.delete(&key).await.unwrap();
        assert_eq!(storage.read(&key, 100).await, Ok(None));

        let url = storage.presign_put(&key, "application/pdf", 8, Duration::from_secs(300)).unwrap();
        assert!(url.starts_with(&format!("/api/files/{id}/content?exp=")), "{url}");
        let (exp, sig) = url.split_once("?exp=").unwrap().1.split_once("&sig=").unwrap();
        let exp: i64 = exp.parse().unwrap();
        assert!(storage.signer().verify(id, "PUT", exp, sig, Utc::now().timestamp()).is_ok());
        assert!(storage.signer().verify(id, "GET", exp, sig, Utc::now().timestamp()).is_err());
        let get = storage.presign_get(&format!("test/2026/11/{id}.pdf"), "", "", Duration::from_secs(300)).unwrap();
        assert!(get.contains(&format!("/{id}/content?")));
        let _ = std::fs::remove_dir_all(root);
    }
}
