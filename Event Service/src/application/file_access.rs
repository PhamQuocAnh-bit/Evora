use super::*;

impl EventUseCases {
    /// T-300: File Service hỏi quyền với tệp đính kèm. `Ok(None)` = không có quyền (403);
    /// Đối tượng không tồn tại / chưa hỗ trợ (payment trước T-402) cũng là `Ok(None)` – File không phân biệt được với
    /// "không có quyền" nên không dò được dữ liệu. Kết quả: (sự kiện, quan hệ, được chia sẻ cho khách).
    pub async fn file_access(&self, p: &Principal, entity: FileEntity, entity_id: Uuid, action: FileAction, uploaded_by_me: bool) -> Result<Option<(Uuid, &'static str, bool)>, EventError> {
        if entity == FileEntity::TaskComment {
            return self.comment_file_access(p, entity_id, action).await;
        }
        let Some(target) = self.repository.file_target(entity, entity_id, p.user_id).await? else {
            return Ok(None);
        };
        let supervisor = p.is_supervisor();
        // T-402 (Q-T402-6): Kế toán xem chứng từ thanh toán của mọi sự kiện (không tải lên / xóa, không thấy tệp khác)
        if entity == FileEntity::Payment && action == FileAction::View && p.has_permission(perm::PAYMENT_CONFIRM) {
            return Ok(Some((target.event_id, "staff", false)));
        }
        Ok(file_access_relation(&target, entity, action, uploaded_by_me, supervisor).map(|relation| (target.event_id, relation, can_share_with_customer(&target, supervisor))))
    }
}
