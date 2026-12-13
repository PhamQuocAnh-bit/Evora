// T-705: dữ liệu kèm theo danh sách hồ sơ / sự kiện trong một lời gọi (thay N+1 của Front-end)
async fn request_related(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Query(page): Query<Page>,
) -> Result<Json<crate::application::RequestRelated>, ApiError> {
    Ok(Json(s.cases.request_related(&p, page.limit.unwrap_or(100), page.offset.unwrap_or(0)).await.map_err(map_error)?))
}
async fn event_related(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Query(page): Query<Page>,
) -> Result<Json<crate::application::EventRelated>, ApiError> {
    Ok(Json(s.cases.event_related(&p, page.limit.unwrap_or(100), page.offset.unwrap_or(0)).await.map_err(map_error)?))
}
