// ---- T-501 / UC-17, UC-18: bản tin, theo dõi sự kiện, tổng quan trước khi hoàn tất, hoàn tất
async fn list_event_updates(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<Vec<EventUpdate>>, ApiError> {
    Ok(Json(s.cases.list_event_updates(&p, id).await.map_err(map_error)?))
}
async fn post_event_update(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<NewEventUpdate>) -> Result<(StatusCode, Json<EventUpdate>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.post_event_update(&p, id, i).await.map_err(map_error)?)))
}
async fn event_tracking(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<TrackingView>, ApiError> {
    Ok(Json(s.cases.event_tracking(&p, id).await.map_err(map_error)?))
}
async fn closure_check(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<ClosureCheck>, ApiError> {
    Ok(Json(s.cases.closure_check(&p, id).await.map_err(map_error)?))
}
async fn complete_event(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<CompleteEvent>) -> Result<Json<Event>, ApiError> {
    Ok(Json(s.cases.complete_event(&p, id, i).await.map_err(map_error)?))
}
