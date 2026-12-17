//! Luật quyền tệp đính kèm (T-300): File Service hỏi Event qua `GET /internal/access`.
//! Event tự suy ra sự kiện từ đối tượng nghiệp vụ (không tin event_id client gửi) rồi quyết định theo bảng dưới.

use uuid::Uuid;

/// Loại đối tượng được gắn tệp (file_attachments.entity_type – ERD A.40)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileEntity {
    TaskProgress,
    EventCost,
    Payment,
    EventDocument,
    /// Tệp trong góp ý của khách (entity_id = event_tasks.id) – quyền theo phần góp ý, không qua bảng dưới
    TaskComment,
}
impl FileEntity {
    pub fn parse(raw: &str) -> Option<Self> {
        Some(match raw {
            "task_progress" => Self::TaskProgress,
            "event_cost" => Self::EventCost,
            "payment" => Self::Payment,
            "event_document" => Self::EventDocument,
            "task_comment" => Self::TaskComment,
            _ => return None,
        })
    }
    pub fn as_str(self) -> &'static str {
        match self {
            Self::TaskProgress => "task_progress",
            Self::EventCost => "event_cost",
            Self::Payment => "payment",
            Self::EventDocument => "event_document",
            Self::TaskComment => "task_comment",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileAction {
    Upload,
    View,
    Delete,
}
impl FileAction {
    pub fn parse(raw: &str) -> Option<Self> {
        Some(match raw {
            "upload" => Self::Upload,
            "view" => Self::View,
            "delete" => Self::Delete,
            _ => return None,
        })
    }
}

/// Quan hệ của người dùng với sự kiện chứa đối tượng (đọc từ CSDL)
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileTarget {
    pub event_id: Uuid,
    pub event_status: String,
    pub is_manager: bool,
    pub is_customer: bool,
    /// Thành viên sự kiện hoặc được giao bất kỳ công việc nào của sự kiện
    pub is_member: bool,
    /// task_progress: được giao đúng công việc của bản cập nhật tiến độ đó
    pub is_entity_assignee: bool,
}

/// Kết quả: `Some("staff" | "customer")` khi được phép, `None` khi không
pub fn file_access_relation(target: &FileTarget, entity: FileEntity, action: FileAction, uploaded_by_me: bool, supervisor: bool) -> Option<&'static str> {
    let staff = supervisor || target.is_manager || target.is_member;
    let manager = supervisor || target.is_manager;
    let closed = matches!(target.event_status.as_str(), "completed" | "cancelled");
    let allowed = match action {
        FileAction::View => staff || target.is_customer,
        FileAction::Upload => {
            !closed
                && match entity {
                    FileEntity::TaskProgress => target.is_entity_assignee || manager,
                    FileEntity::EventCost | FileEntity::EventDocument => manager,
                    // Chứng từ thanh toán: khách tải ủy nhiệm chi, quản lý tải hóa đơn
                    FileEntity::Payment => target.is_customer || manager,
                    FileEntity::TaskComment => false,
                }
        }
        FileAction::Delete => manager || (uploaded_by_me && !closed && (staff || target.is_customer)),
    };
    allowed.then_some(if staff { "staff" } else { "customer" })
}

/// UC-17: chỉ QLSK phụ trách sự kiện hoặc Quản lý/Admin (event.supervise) được chia sẻ tệp cho khách
pub fn can_share_with_customer(target: &FileTarget, supervisor: bool) -> bool {
    supervisor || target.is_manager
}

#[cfg(test)]
mod tests {
    use super::*;

    fn target(f: impl FnOnce(&mut FileTarget)) -> FileTarget {
        let mut t = FileTarget { event_id: Uuid::nil(), event_status: "in_progress".into(), is_manager: false, is_customer: false, is_member: false, is_entity_assignee: false };
        f(&mut t);
        t
    }

    #[test]
    fn outsiders_get_nothing() {
        let outsider = target(|_| {});
        for action in [FileAction::Upload, FileAction::View, FileAction::Delete] {
            for entity in [FileEntity::TaskProgress, FileEntity::EventCost, FileEntity::Payment, FileEntity::EventDocument] {
                assert_eq!(file_access_relation(&outsider, entity, action, true, false), None);
            }
        }
    }

    #[test]
    fn staff_and_customer_rules() {
        let assignee = target(|t| {
            t.is_member = true;
            t.is_entity_assignee = true;
        });
        assert_eq!(file_access_relation(&assignee, FileEntity::TaskProgress, FileAction::Upload, false, false), Some("staff"));
        assert_eq!(file_access_relation(&assignee, FileEntity::EventCost, FileAction::Upload, false, false), None);
        assert_eq!(file_access_relation(&assignee, FileEntity::EventCost, FileAction::View, false, false), Some("staff"));
        assert_eq!(file_access_relation(&assignee, FileEntity::TaskProgress, FileAction::Delete, false, false), None);
        assert_eq!(file_access_relation(&assignee, FileEntity::TaskProgress, FileAction::Delete, true, false), Some("staff"));

        let customer = target(|t| t.is_customer = true);
        assert_eq!(file_access_relation(&customer, FileEntity::EventDocument, FileAction::View, false, false), Some("customer"));
        assert_eq!(file_access_relation(&customer, FileEntity::Payment, FileAction::Upload, false, false), Some("customer"));
        assert_eq!(file_access_relation(&customer, FileEntity::EventDocument, FileAction::Upload, false, false), None);
        assert_eq!(file_access_relation(&customer, FileEntity::Payment, FileAction::Delete, false, false), None);

        let manager = target(|t| t.is_manager = true);
        assert_eq!(file_access_relation(&manager, FileEntity::EventCost, FileAction::Upload, false, false), Some("staff"));
        assert_eq!(file_access_relation(&manager, FileEntity::Payment, FileAction::Delete, false, false), Some("staff"));
        // Giám sát (quản lý / admin) không cần là thành viên
        assert_eq!(file_access_relation(&target(|_| {}), FileEntity::EventDocument, FileAction::Upload, false, true), Some("staff"));
    }

    #[test]
    fn closed_events_are_read_only_except_for_managers_deleting() {
        let done = target(|t| {
            t.event_status = "completed".into();
            t.is_member = true;
            t.is_entity_assignee = true;
            t.is_customer = false;
        });
        assert_eq!(file_access_relation(&done, FileEntity::TaskProgress, FileAction::Upload, false, false), None);
        assert_eq!(file_access_relation(&done, FileEntity::TaskProgress, FileAction::Delete, true, false), None);
        assert_eq!(file_access_relation(&done, FileEntity::TaskProgress, FileAction::View, false, false), Some("staff"));
        let cancelled_manager = target(|t| {
            t.event_status = "cancelled".into();
            t.is_manager = true;
        });
        assert_eq!(file_access_relation(&cancelled_manager, FileEntity::EventCost, FileAction::Upload, false, false), None);
        assert_eq!(file_access_relation(&cancelled_manager, FileEntity::EventCost, FileAction::Delete, false, false), Some("staff"));
        assert_eq!(FileEntity::parse("payment").map(FileEntity::as_str), Some("payment"));
        // Chỉ QLSK phụ trách / giám sát được chia sẻ cho khách; thành viên, người được giao việc, khách thì không
        assert!(can_share_with_customer(&cancelled_manager, false));
        assert!(can_share_with_customer(&target(|_| {}), true));
        assert!(!can_share_with_customer(&done, false));
        assert!(!can_share_with_customer(&target(|t| t.is_customer = true), false));
        assert_eq!(FileAction::parse("edit"), None);
    }
}
