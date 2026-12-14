//! Góp ý của khách hàng trong công việc đang thực hiện.
//! - Khách của sự kiện: chỉ công việc được chia sẻ. Góp ý báo cho QLSK phụ trách và người được giao việc.
//! - QLSK phụ trách / Quản lý: trả lời khách. Người được giao việc: chỉ đọc để làm theo. Người khác ⇒ 404 (không lộ).
use super::operations::notify;
use super::*;

struct CommentAccess {
    detail: TaskDetail,
    event: Event,
    customer: bool,
    /// Vì sao không gửi được (None = gửi được)
    blocked: Option<&'static str>,
}

fn owner_link_for(event_id: Uuid, task_id: Uuid) -> String {
    format!("/app/events/{event_id}?tab=tasks&task={task_id}")
}

impl EventUseCases {
    async fn comment_access(&self, p: &Principal, task_id: Uuid) -> Result<CommentAccess, EventError> {
        let detail = self.repository.task_detail(task_id).await?.ok_or(EventError::NotFound)?;
        let event = self.repository.get_event(detail.task.event_id).await?;
        let customer = event.customer_user_id == Some(p.user_id) || event.customer_id == Some(p.user_id);
        let manager = p.is_supervisor() || (event.event_manager_id == p.user_id && p.has_permission(perm::EVENT_MANAGE));
        let blocked = if customer {
            if !detail.task.is_customer_visible {
                return Err(EventError::NotFound);
            }
            comments_closed(&event.status, &detail.task.status)
        } else if manager {
            comments_closed(&event.status, &detail.task.status)
                .or((!detail.task.is_customer_visible).then_some("Công việc chưa chia sẻ cho khách hàng."))
                .or(event.customer_user_id.or(event.customer_id).is_none().then_some("Khách hàng chưa có tài khoản – vui lòng liên hệ trực tiếp."))
        } else if self.repository.is_task_assignee(task_id, p.user_id).await? {
            Some("Quản lý sự kiện là người trả lời khách hàng. Cần báo lại điều gì, hãy ghi ở ghi chú công việc.")
        } else {
            return Err(EventError::NotFound);
        };
        Ok(CommentAccess { detail, event, customer, blocked })
    }

    pub async fn task_comments(&self, p: &Principal, task_id: Uuid) -> Result<TaskCommentThread, EventError> {
        let access = self.comment_access(p, task_id).await?;
        Ok(TaskCommentThread { task_id, can_post: access.blocked.is_none(), closed_reason: access.blocked, comments: self.repository.task_comments(task_id).await? })
    }

    pub async fn add_task_comment(&self, p: &Principal, task_id: Uuid, input: NewTaskComment) -> Result<TaskComment, EventError> {
        let CommentAccess { detail, event, customer, blocked } = self.comment_access(p, task_id).await?;
        if let Some(reason) = blocked {
            return Err(EventError::Locked(reason.into()));
        }
        let input = clean_comment(input)?;
        for file in &input.file_ids {
            match self.evidence.file_links(*file).await? {
                Some((status, links)) if status == "active" && links.iter().any(|(kind, id)| kind == FileEntity::TaskComment.as_str() && *id == task_id) => {}
                _ => return Err(EventError::Validation("Tệp đính kèm không hợp lệ hoặc không thuộc công việc này – vui lòng tải lên lại".into())),
            }
        }
        let role = if customer {
            "customer"
        } else if event.event_manager_id == p.user_id {
            "event_manager"
        } else {
            "manager"
        };
        let actor = p.user_id;
        // Quản lý đã trả lời trong công việc này thì được báo khi khách viết tiếp (khách không chỉ nói với QLSK phụ trách)
        let mut repliers: Vec<Uuid> = Vec::new();
        if customer {
            for comment in self.repository.task_comments(task_id).await? {
                if comment.sender_role == "manager" && comment.sender_id != event.event_manager_id && !repliers.contains(&comment.sender_id) {
                    repliers.push(comment.sender_id);
                }
            }
        }
        let outbox = move |comment: &TaskComment| {
            let body = format!("{}: {}", detail.task.title, comment_preview(comment));
            let owner_link = owner_link_for(event.id, task_id);
            let mut out = OutboxEvent::new("task.comment", "task", task_id);
            if customer {
                out = out.notify(notify(event.event_manager_id, "Khách hàng góp ý công việc", body.clone(), owner_link));
                for user in detail.task.assignee_ids.iter().filter(|u| **u != event.event_manager_id) {
                    out = out.notify(notify(*user, "Khách hàng góp ý công việc của bạn", body.clone(), format!("/app/my-tasks?task={task_id}")));
                }
                for user in &repliers {
                    out = out.notify(notify(*user, "Khách hàng trả lời trong công việc", body.clone(), owner_link_for(event.id, task_id)));
                }
                return vec![out];
            }
            if let Some(to) = event.customer_user_id.or(event.customer_id) {
                out = out.notify(notify(to, "Evora trả lời góp ý của bạn", body.clone(), format!("/khach-hang/su-kien/{}?task={task_id}", event.id)));
            }
            // Quản lý trả lời thay: QLSK phụ trách phải biết để không hứa khác đi
            if event.event_manager_id != actor {
                out = out.notify(notify(event.event_manager_id, "Quản lý đã trả lời góp ý của khách", body, owner_link));
            }
            vec![out]
        };
        self.repository.add_task_comment(task_id, actor, role, input, &outbox).await
    }

    /// File Service hỏi quyền với tệp trong góp ý: ai đọc được góp ý thì xem được tệp, ai gửi được thì tải lên được.
    /// Không xóa – tệp đã gửi là một phần của lịch sử. Không có quyền / không tồn tại → `None`.
    pub(super) async fn comment_file_access(&self, p: &Principal, task_id: Uuid, action: FileAction) -> Result<Option<(Uuid, &'static str, bool)>, EventError> {
        let access = match self.comment_access(p, task_id).await {
            Ok(access) => access,
            Err(EventError::Forbidden | EventError::NotFound) => return Ok(None),
            Err(error) => return Err(error),
        };
        let allowed = match action {
            FileAction::View => true,
            FileAction::Upload => access.blocked.is_none(),
            FileAction::Delete => false,
        };
        Ok(allowed.then_some((access.event.id, if access.customer { "customer" } else { "staff" }, !access.customer)))
    }
}
