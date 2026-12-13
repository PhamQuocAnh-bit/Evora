// T-300: File Service hỏi quyền với tệp đính kèm – GET /internal/access
// Chỉ gọi giữa các service: khóa nội bộ sai/thiếu → 404 (không lộ endpoint; File coi 404 là lỗi cấu hình → 503);
// không có quyền HOẶC đối tượng không tồn tại → 403 {"allowed":false}. Kong chặn /api/events/internal.
// Người dùng thật vẫn phải có access token hợp lệ (File chuyển tiếp token) – Event tự xác thực.

#[derive(Deserialize)]
struct InternalAccessQuery {
    entity_type: String,
    entity_id: Uuid,
    action: String,
    #[serde(default)]
    uploaded_by_me: bool,
}

async fn internal_access(State(s): State<StateData>, headers: HeaderMap, Query(q): Query<InternalAccessQuery>) -> Response {
    let supplied = headers.get("x-internal-service-key").and_then(|v| v.to_str().ok()).unwrap_or_default();
    let key_ok = s.internal_key.as_deref().is_some_and(|key| crate::adapters::hardening::secure_eq(supplied, key));
    if !key_ok {
        return map_error(EventError::NotFound).into_response();
    }
    let Some(token) = headers.get(axum::http::header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")) else {
        return map_error(EventError::Unauthorized).into_response();
    };
    let principal = match s.identity.authenticate(token).await {
        Ok(principal) => principal,
        Err(error) => return map_error(error).into_response(),
    };
    let (Some(entity), Some(action)) = (FileEntity::parse(&q.entity_type), FileAction::parse(&q.action)) else {
        return map_error(EventError::Validation("Loại đối tượng hoặc thao tác không hợp lệ".into())).into_response();
    };
    match s.cases.file_access(&principal, entity, q.entity_id, action, q.uploaded_by_me).await {
        Ok(Some((event_id, relation, can_share))) => Json(serde_json::json!({ "allowed": true, "event_id": event_id, "relation": relation, "can_share_with_customer": can_share })).into_response(),
        Ok(None) => (StatusCode::FORBIDDEN, Json(serde_json::json!({ "allowed": false }))).into_response(),
        Err(error) => map_error(error).into_response(),
    }
}
