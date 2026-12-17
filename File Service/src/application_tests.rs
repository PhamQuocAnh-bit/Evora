//! Kiểm thử use case bằng bộ nhớ: kho `memory` (adapter local chỉ cho test), repository và chính sách quyền giả

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};

use chrono::{DateTime, Utc};

use super::*;
use crate::ports::{AttachmentRecord, FileRecord};

#[derive(Default)]
struct MemoryStorage {
    objects: Mutex<HashMap<String, Vec<u8>>>,
}
#[async_trait::async_trait]
impl Storage for MemoryStorage {
    fn provider(&self) -> &'static str {
        "local"
    }
    fn presign_put(&self, key: &str, content_type: &str, size: u64, ttl: Duration) -> Result<String, FileError> {
        Ok(format!("memory://put/{key}?type={content_type}&size={size}&ttl={}", ttl.as_secs()))
    }
    fn presign_get(&self, key: &str, disposition: &str, _: &str, ttl: Duration) -> Result<String, FileError> {
        Ok(format!("memory://get/{key}?ttl={}&d={}", ttl.as_secs(), disposition.len()))
    }
    async fn read(&self, key: &str, max_bytes: u64) -> Result<Option<Vec<u8>>, FileError> {
        match self.objects.lock().unwrap().get(key) {
            Some(bytes) if bytes.len() as u64 > max_bytes => Err(FileError::TooLarge),
            other => Ok(other.cloned()),
        }
    }
    async fn write(&self, key: &str, _: &str, bytes: Vec<u8>) -> Result<(), FileError> {
        self.objects.lock().unwrap().insert(key.into(), bytes);
        Ok(())
    }
    async fn delete(&self, key: &str) -> Result<(), FileError> {
        self.objects.lock().unwrap().remove(key);
        Ok(())
    }
}

struct Row {
    file: FileRecord,
    attachment: NewAttachment,
    sha256: Option<String>,
}
#[derive(Default)]
struct MemoryRepo {
    rows: Mutex<HashMap<Uuid, Row>>,
}
impl MemoryRepo {
    fn status(&self, id: Uuid) -> String {
        self.rows.lock().unwrap()[&id].file.status.clone()
    }
    fn age(&self, id: Uuid, at: DateTime<Utc>) {
        self.rows.lock().unwrap().get_mut(&id).unwrap().file.created_at = at;
    }
    fn set_status(&self, id: Uuid, from: &str, to: &str) -> bool {
        let mut rows = self.rows.lock().unwrap();
        match rows.get_mut(&id) {
            Some(row) if row.file.status == from => {
                row.file.status = to.into();
                true
            }
            _ => false,
        }
    }
}
#[async_trait::async_trait]
impl FileRepository for MemoryRepo {
    async fn create_pending(&self, file: NewFile, attachment: NewAttachment) -> Result<(), FileError> {
        let record = FileRecord {
            id: file.id,
            original_name: file.original_name,
            storage_key: file.storage_key,
            declared_mime: file.declared_mime.into(),
            mime_type: None,
            size_bytes: file.size_bytes as i64,
            status: "pending".into(),
            uploaded_by: file.uploaded_by,
            created_at: Utc::now(),
        };
        self.rows.lock().unwrap().insert(file.id, Row { file: record, attachment, sha256: None });
        Ok(())
    }
    async fn get(&self, id: Uuid) -> Result<Option<FileRecord>, FileError> {
        Ok(self.rows.lock().unwrap().get(&id).map(|row| row.file.clone()))
    }
    async fn attachments(&self, file_id: Uuid) -> Result<Vec<AttachmentRecord>, FileError> {
        Ok(self.rows.lock().unwrap().get(&file_id).map(|row| AttachmentRecord { entity_type: row.attachment.entity_type, entity_id: row.attachment.entity_id, is_customer_visible: row.attachment.is_customer_visible }).into_iter().collect())
    }
    async fn mark_active(&self, id: Uuid, checked: &CheckedContent) -> Result<bool, FileError> {
        let ok = self.set_status(id, "pending", "active");
        if ok {
            let mut rows = self.rows.lock().unwrap();
            let row = rows.get_mut(&id).unwrap();
            row.file.mime_type = Some(checked.mime.into());
            row.sha256 = Some(checked.sha256.clone());
        }
        Ok(ok)
    }
    async fn mark_rejected(&self, id: Uuid, _: &str) -> Result<bool, FileError> {
        Ok(self.set_status(id, "pending", "rejected"))
    }
    async fn soft_delete(&self, id: Uuid) -> Result<bool, FileError> {
        Ok(self.set_status(id, "active", "deleted"))
    }
    async fn set_customer_visible(&self, id: Uuid, visible: bool) -> Result<bool, FileError> {
        let mut rows = self.rows.lock().unwrap();
        let internal = |row: &Row| matches!(row.attachment.document_type.as_deref(), Some("invoice" | "receipt"));
        Ok(match rows.get_mut(&id).filter(|row| !visible || !internal(row)) {
            Some(row) => {
                row.attachment.is_customer_visible = visible;
                true
            }
            None => false,
        })
    }
    async fn list_for_entity(&self, entity_type: EntityType, entity_id: Uuid, customer_only: bool) -> Result<Vec<FileView>, FileError> {
        let rows = self.rows.lock().unwrap();
        Ok(rows
            .values()
            .filter(|r| r.file.status == "active" && r.attachment.entity_type == entity_type && r.attachment.entity_id == entity_id)
            .filter(|r| !customer_only || r.attachment.is_customer_visible)
            .map(|r| FileView {
                id: r.file.id,
                original_name: r.file.original_name.clone(),
                mime_type: r.file.mime_type.clone(),
                file_kind: "pdf".into(),
                size_bytes: r.file.size_bytes,
                status: r.file.status.clone(),
                document_type: r.attachment.document_type.clone(),
                title: r.attachment.title.clone(),
                is_customer_visible: r.attachment.is_customer_visible,
                uploaded_by: r.file.uploaded_by,
                uploaded_at: None,
            })
            .collect())
    }
    async fn count_active(&self, entity_type: EntityType, entity_id: Uuid) -> Result<Vec<(String, i64)>, FileError> {
        let mut counts: std::collections::BTreeMap<String, i64> = Default::default();
        for row in self.rows.lock().unwrap().values() {
            if row.file.status == "active" && row.attachment.entity_type == entity_type && row.attachment.entity_id == entity_id {
                *counts.entry(row.attachment.document_type.clone().unwrap_or_else(|| "other".into())).or_default() += 1;
            }
        }
        Ok(counts.into_iter().collect())
    }
    async fn stale_pending(&self, before: DateTime<Utc>, _: i64) -> Result<Vec<Uuid>, FileError> {
        Ok(self.rows.lock().unwrap().values().filter(|r| r.file.status == "pending" && r.file.created_at < before).map(|r| r.file.id).collect())
    }
}

/// Quyền giả: token "staff" là QLSK của sự kiện (được chia sẻ cho khách), "member" là nhân viên thường,
/// "customer" là khách của sự kiện, còn lại không có quyền
struct FakeAccess {
    event_id: Uuid,
    down: bool,
}
#[async_trait::async_trait]
impl AccessPolicy for FakeAccess {
    async fn check(&self, token: &str, _: EntityType, _: Uuid, action: Action, mine: bool) -> Result<Access, FileError> {
        if self.down {
            return Err(FileError::Unavailable);
        }
        let relation = match token {
            "staff" | "member" => Relation::Staff,
            "customer" => Relation::Customer,
            _ => return Ok(Access::denied()),
        };
        // Khách chỉ được xóa tệp của chính mình
        let allowed = !(action == Action::Delete && relation == Relation::Customer && !mine);
        Ok(Access { allowed, event_id: Some(self.event_id), relation: Some(relation), can_share_with_customer: token == "staff" })
    }
}

struct Fixture {
    cases: FileUseCases,
    repo: Arc<MemoryRepo>,
    storage: Arc<MemoryStorage>,
    staff: Principal,
    customer: Principal,
}

fn fixture(down: bool) -> Fixture {
    let repo = Arc::new(MemoryRepo::default());
    let storage = Arc::new(MemoryStorage::default());
    let settings = Settings { env: "test".into(), max_bytes: HARD_MAX_BYTES, url_ttl: Duration::from_secs(300), pending_ttl: Duration::from_secs(86400) };
    let cases = FileUseCases::new(repo.clone(), storage.clone(), Arc::new(FakeAccess { event_id: Uuid::new_v4(), down }), settings);
    let person = || Principal { user_id: Uuid::new_v4(), email: "x@evora.test".into(), roles: vec![] };
    Fixture { cases, repo, storage, staff: person(), customer: person() }
}

fn input(name: &str, size: i64) -> UploadIntentInput {
    UploadIntentInput { file_name: name.into(), size_bytes: size, entity_type: "event_cost".into(), entity_id: Uuid::new_v4(), document_type: Some("receipt".into()), title: None, customer_visible: None }
}

fn pdf(len: usize) -> Vec<u8> {
    let mut bytes = b"%PDF-1.7\n".to_vec();
    bytes.resize(len, b'x');
    bytes
}

impl Fixture {
    /// Giả lập trình duyệt PUT lên khóa tạm
    fn browser_put(&self, id: Uuid, bytes: Vec<u8>) {
        self.storage.objects.lock().unwrap().insert(incoming_key("test", id), bytes);
    }
    fn object(&self, key: &str) -> Option<Vec<u8>> {
        self.storage.objects.lock().unwrap().get(key).cloned()
    }
}

#[tokio::test]
async fn upload_complete_download_happy_path() {
    let f = fixture(false);
    let intent = f.cases.create_upload_intent(&f.staff, "staff", input("hoa-don.pdf", 100)).await.unwrap();
    assert_eq!(intent.method, "PUT");
    assert_eq!(intent.content_type, "application/pdf");
    assert_eq!(intent.expires_in, 300);
    assert!(intent.upload_url.contains(&format!("incoming/test/{}", intent.file_id)));
    assert!(intent.upload_url.contains("size=100"));
    assert_eq!(f.repo.status(intent.file_id), "pending");
    // Chưa PUT thì chưa hoàn tất được, vẫn giữ pending
    assert!(matches!(f.cases.complete(&f.staff, intent.file_id).await, Err(FileError::Validation(_))));
    assert_eq!(f.repo.status(intent.file_id), "pending");

    f.browser_put(intent.file_id, pdf(100));
    let done = f.cases.complete(&f.staff, intent.file_id).await.unwrap();
    assert_eq!(done.status, "active");
    assert_eq!(f.repo.status(intent.file_id), "active");
    let key = f.repo.get(intent.file_id).await.unwrap().unwrap().storage_key;
    assert!(key.starts_with("test/") && key.ends_with(&format!("{}.pdf", intent.file_id)), "{key}");
    assert_eq!(f.object(&key), Some(pdf(100)));
    assert_eq!(f.object(&incoming_key("test", intent.file_id)), None, "tệp tạm đã xóa");
    // Gọi lại complete không lỗi (idempotent)
    assert_eq!(f.cases.complete(&f.staff, intent.file_id).await.unwrap().status, "active");

    let download = f.cases.download_url(&f.staff, "staff", intent.file_id).await.unwrap();
    assert!(download.url.contains(&key));
    assert_eq!(download.expires_in, 300);
}

#[tokio::test]
async fn rejects_renamed_executable_and_wrong_size() {
    let f = fixture(false);
    let exe = f.cases.create_upload_intent(&f.staff, "staff", input("virus.pdf", 20)).await.unwrap();
    f.browser_put(exe.file_id, b"MZ\x90\0aaaaaaaaaaaaaaaa".to_vec());
    assert_eq!(f.cases.complete(&f.staff, exe.file_id).await, Err(FileError::Rejected("Nội dung tệp không thuộc loại được phép")));
    assert_eq!(f.repo.status(exe.file_id), "rejected");
    assert_eq!(f.object(&incoming_key("test", exe.file_id)), None, "tệp bị từ chối đã xóa khỏi kho");
    // Không hoàn tất lại được tệp đã bị từ chối
    assert_eq!(f.cases.complete(&f.staff, exe.file_id).await, Err(FileError::Conflict));
    assert_eq!(f.cases.download_url(&f.staff, "staff", exe.file_id).await, Err(FileError::NotFound));

    let big = f.cases.create_upload_intent(&f.staff, "staff", input("bien-ban.pdf", 50)).await.unwrap();
    f.browser_put(big.file_id, pdf(80));
    assert_eq!(f.cases.complete(&f.staff, big.file_id).await, Err(FileError::Rejected("Kích thước tệp không khớp với khai báo")));
    assert_eq!(f.repo.status(big.file_id), "rejected");
}

#[tokio::test]
async fn intent_validation_happens_before_any_storage_call() {
    let f = fixture(false);
    assert_eq!(f.cases.create_upload_intent(&f.staff, "staff", input("setup.exe", 10)).await, Err(FileError::UnsupportedType));
    assert!(matches!(f.cases.create_upload_intent(&f.staff, "staff", input("../../x.pdf", 10)).await, Err(FileError::Validation(_))));
    assert_eq!(f.cases.create_upload_intent(&f.staff, "staff", input("a.pdf", HARD_MAX_BYTES as i64 + 1)).await, Err(FileError::TooLarge));
    let mut wrong_entity = input("a.pdf", 10);
    wrong_entity.entity_type = "users".into();
    assert!(matches!(f.cases.create_upload_intent(&f.staff, "staff", wrong_entity).await, Err(FileError::Validation(_))));
    assert!(f.repo.rows.lock().unwrap().is_empty());
}

#[tokio::test]
async fn outsiders_get_403_and_event_outage_fails_closed() {
    let f = fixture(false);
    assert_eq!(f.cases.create_upload_intent(&f.staff, "stranger", input("a.pdf", 10)).await, Err(FileError::Forbidden));
    let intent = f.cases.create_upload_intent(&f.staff, "staff", input("a.pdf", 10)).await.unwrap();
    f.browser_put(intent.file_id, pdf(10));
    f.cases.complete(&f.staff, intent.file_id).await.unwrap();
    assert_eq!(f.cases.download_url(&f.customer, "stranger", intent.file_id).await, Err(FileError::Forbidden));
    // Người khác không hoàn tất được tệp của người tải lên (không lộ tồn tại)
    assert_eq!(f.cases.complete(&f.customer, intent.file_id).await, Err(FileError::NotFound));

    let down = fixture(true);
    assert_eq!(down.cases.create_upload_intent(&down.staff, "staff", input("a.pdf", 10)).await, Err(FileError::Unavailable));
}

#[tokio::test]
async fn customers_only_see_visible_files() {
    let f = fixture(false);
    let hidden = f.cases.create_upload_intent(&f.staff, "staff", input("noi-bo.pdf", 10)).await.unwrap();
    f.browser_put(hidden.file_id, pdf(10));
    f.cases.complete(&f.staff, hidden.file_id).await.unwrap();
    assert_eq!(f.cases.download_url(&f.customer, "customer", hidden.file_id).await, Err(FileError::Forbidden));

    let mut shared = input("hop-dong.pdf", 10);
    shared.customer_visible = Some(true);
    let shared = f.cases.create_upload_intent(&f.staff, "staff", shared).await.unwrap();
    f.browser_put(shared.file_id, pdf(10));
    f.cases.complete(&f.staff, shared.file_id).await.unwrap();
    assert!(f.cases.download_url(&f.customer, "customer", shared.file_id).await.is_ok());

    // Tệp khách tự tải lên luôn hiển thị với khách
    let own = f.cases.create_upload_intent(&f.customer, "customer", input("uy-nhiem-chi.pdf", 10)).await.unwrap();
    assert!(f.repo.rows.lock().unwrap()[&own.file_id].attachment.is_customer_visible);
}

#[tokio::test]
async fn delete_is_soft_and_checked_by_event() {
    let f = fixture(false);
    let intent = f.cases.create_upload_intent(&f.staff, "staff", input("a.pdf", 10)).await.unwrap();
    f.browser_put(intent.file_id, pdf(10));
    f.cases.complete(&f.staff, intent.file_id).await.unwrap();
    let key = f.repo.get(intent.file_id).await.unwrap().unwrap().storage_key;
    // Khách không xóa được tệp của nhân viên
    assert_eq!(f.cases.delete(&f.customer, "customer", intent.file_id).await, Err(FileError::Forbidden));
    f.cases.delete(&f.staff, "staff", intent.file_id).await.unwrap();
    assert_eq!(f.repo.status(intent.file_id), "deleted");
    assert!(f.object(&key).is_some(), "xóa mềm: object vẫn giữ theo chính sách lưu trữ");
    assert_eq!(f.cases.download_url(&f.staff, "staff", intent.file_id).await, Err(FileError::NotFound));
    assert_eq!(f.cases.delete(&f.staff, "staff", intent.file_id).await, Err(FileError::NotFound));
}

#[tokio::test]
async fn cleanup_rejects_only_stale_pending_files() {
    let f = fixture(false);
    let stale = f.cases.create_upload_intent(&f.staff, "staff", input("cu.pdf", 10)).await.unwrap();
    let fresh = f.cases.create_upload_intent(&f.staff, "staff", input("moi.pdf", 10)).await.unwrap();
    f.browser_put(stale.file_id, pdf(10));
    f.repo.age(stale.file_id, Utc::now() - chrono::Duration::hours(25));
    assert_eq!(f.cases.cleanup_pending().await.unwrap(), 1);
    assert_eq!(f.repo.status(stale.file_id), "rejected");
    assert_eq!(f.repo.status(fresh.file_id), "pending");
    assert_eq!(f.object(&incoming_key("test", stale.file_id)), None);
}

#[tokio::test]
async fn list_hides_internal_files_from_customers() {
    let f = fixture(false);
    let mut shared = input("hop-dong.pdf", 10);
    let entity = shared.entity_id;
    shared.customer_visible = Some(true);
    let mut internal = input("noi-bo.pdf", 10);
    internal.entity_id = entity;
    for item in [shared, internal] {
        let intent = f.cases.create_upload_intent(&f.staff, "staff", item).await.unwrap();
        f.browser_put(intent.file_id, pdf(10));
        f.cases.complete(&f.staff, intent.file_id).await.unwrap();
    }
    assert_eq!(f.cases.list("staff", "event_cost", entity).await.unwrap().len(), 2);
    let seen = f.cases.list("customer", "event_cost", entity).await.unwrap();
    assert_eq!(seen.len(), 1);
    assert_eq!(seen[0].original_name, "hop-dong.pdf");
    assert_eq!(f.cases.list("stranger", "event_cost", entity).await, Err(FileError::Forbidden));
}

#[tokio::test]
async fn local_content_upload_checks_type_size_and_state() {
    let f = fixture(false);
    let intent = f.cases.create_upload_intent(&f.staff, "staff", input("hoa-don.pdf", 10)).await.unwrap();
    let id = intent.file_id;
    assert!(matches!(f.cases.put_content(id, Some("image/png"), pdf(10)).await, Err(FileError::Validation(_))));
    assert!(matches!(f.cases.put_content(id, None, pdf(10)).await, Err(FileError::Validation(_))));
    assert!(matches!(f.cases.put_content(id, Some("application/pdf"), pdf(11)).await, Err(FileError::Validation(_))));
    assert_eq!(f.cases.put_content(Uuid::new_v4(), Some("application/pdf"), pdf(10)).await, Err(FileError::NotFound));
    f.cases.put_content(id, Some("application/pdf; charset=binary"), pdf(10)).await.unwrap();
    assert_eq!(f.object(&incoming_key("test", id)), Some(pdf(10)));
    // Chưa complete thì chưa tải xuống được
    assert_eq!(f.cases.get_content(id).await, Err(FileError::NotFound));
    f.cases.complete(&f.staff, id).await.unwrap();
    // Đã active: không ghi đè được nữa
    assert_eq!(f.cases.put_content(id, Some("application/pdf"), pdf(10)).await, Err(FileError::Conflict));
    let (bytes, mime, name) = f.cases.get_content(id).await.unwrap();
    assert_eq!((bytes, mime.as_str(), name.as_str()), (pdf(10), "application/pdf", "hoa-don.pdf"));
}

#[tokio::test]
async fn only_managers_may_share_files_with_customers() {
    let f = fixture(false);
    let mut shared = input("bien-ban.pdf", 10);
    shared.customer_visible = Some(true);
    // Nhân viên thường (không phải QLSK / Quản lý) gửi customer_visible = true → 403, không tạo bản ghi
    assert_eq!(f.cases.create_upload_intent(&f.staff, "member", shared).await, Err(FileError::Forbidden));
    assert!(f.repo.rows.lock().unwrap().is_empty());
    // Mặc định false thì nhân viên thường vẫn tải lên được
    let own = f.cases.create_upload_intent(&f.staff, "member", input("minh-chung.pdf", 10)).await.unwrap();
    assert!(!f.repo.rows.lock().unwrap()[&own.file_id].attachment.is_customer_visible);
    let mut by_manager = input("hop-dong.pdf", 10);
    by_manager.customer_visible = Some(true);
    let ok = f.cases.create_upload_intent(&f.staff, "staff", by_manager).await.unwrap();
    assert!(f.repo.rows.lock().unwrap()[&ok.file_id].attachment.is_customer_visible);
}

#[tokio::test]
async fn files_in_task_comments_are_always_shared_with_the_customer() {
    let f = fixture(false);
    let sample = UploadIntentInput { entity_type: "task_comment".into(), document_type: None, ..input("mau-san-khau.pdf", 10) };
    let sent = f.cases.create_upload_intent(&f.staff, "member", sample).await.unwrap();
    assert!(f.repo.rows.lock().unwrap()[&sent.file_id].attachment.is_customer_visible);
}

#[tokio::test]
async fn count_active_only_counts_completed_files_of_that_entity() {
    let f = fixture(false);
    let report = Uuid::new_v4();
    let evidence = |name: &str, doc: &str| UploadIntentInput { file_name: name.into(), size_bytes: 10, entity_type: "task_progress".into(), entity_id: report, document_type: Some(doc.into()), title: None, customer_visible: None };
    let a = f.cases.create_upload_intent(&f.staff, "staff", evidence("anh.pdf", "evidence")).await.unwrap();
    let b = f.cases.create_upload_intent(&f.staff, "staff", evidence("hoa-don.pdf", "invoice")).await.unwrap();
    let pending = f.cases.create_upload_intent(&f.staff, "staff", evidence("chua-xong.pdf", "evidence")).await.unwrap();
    for id in [a.file_id, b.file_id] {
        f.browser_put(id, pdf(10));
        f.cases.complete(&f.staff, id).await.unwrap();
    }
    let _ = pending;
    let count = f.cases.count_active("task_progress", report).await.unwrap();
    assert_eq!(count.active, 2, "tệp pending không được tính");
    assert_eq!(count.by_document_type.get("evidence"), Some(&1));
    assert_eq!(count.by_document_type.get("invoice"), Some(&1));
    assert_eq!(f.cases.count_active("task_progress", Uuid::new_v4()).await.unwrap().active, 0);
    assert!(matches!(f.cases.count_active("khong-hop-le", report).await, Err(FileError::Validation(_))));
}
