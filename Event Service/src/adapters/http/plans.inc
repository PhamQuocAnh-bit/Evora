/// UC-08: xem kế hoạch đang soạn / bản mới nhất
async fn get_plan(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<PlanView>, ApiError> {
    Ok(Json(s.cases.get_plan(&p, id).await.map_err(map_error)?))
}
/// UC-08 10a: lưu nháp kế hoạch (giai đoạn + công việc + nguồn lực)
async fn save_plan(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<SavePlanInput>,
) -> Result<Json<PlanView>, ApiError> {
    Ok(Json(s.cases.save_plan_draft(&p, id, i).await.map_err(map_error)?))
}
/// Bước 6: gợi ý kế hoạch từ mẫu theo loại hình sự kiện + hạng mục báo giá đã xác nhận
async fn plan_suggestions(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<EventPlanSuggestion>, ApiError> {
    Ok(Json(s.cases.plan_suggestions(&p, id).await.map_err(map_error)?))
}
/// EV-S12: gợi ý theo luật + việc AI bổ sung (POST vì mỗi lần gọi tốn phí và cho kết quả khác)
async fn ai_plan_suggestions(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<AiPlanSuggestion>, ApiError> {
    Ok(Json(s.cases.ai_plan_suggestions(&p, id).await.map_err(map_error)?))
}
/// UC-09: Quản lý xác nhận / yêu cầu chỉnh sửa kế hoạch
async fn review_plan(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<PlanReviewInput>,
) -> Result<Json<PlanReviewed>, ApiError> {
    Ok(Json(s.cases.review_plan(&p, id, i).await.map_err(map_error)?))
}
/// UC-08 bước 10-15: gửi kế hoạch cho Quản lý xác nhận
async fn submit_plan(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<PlanSubmitted>, ApiError> {
    Ok(Json(s.cases.submit_plan(&p, id).await.map_err(map_error)?))
}
