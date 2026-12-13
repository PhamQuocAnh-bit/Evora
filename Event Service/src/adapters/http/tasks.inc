async fn create_task(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<CreateTask>,
) -> Result<(StatusCode, Json<EventTask>), ApiError> {
    Ok((
        StatusCode::CREATED,
        Json(s.cases.create_task(&p, id, i).await.map_err(map_error)?),
    ))
}
async fn list_tasks(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<EventTask>>, ApiError> {
    Ok(Json(s.cases.list_tasks(&p, id).await.map_err(map_error)?))
}
async fn assign_task(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<AssignTask>,
) -> Result<StatusCode, ApiError> {
    s.cases.assign_task(&p, id, i).await.map_err(map_error)?;
    Ok(StatusCode::NO_CONTENT)
}
/// UC-10 bước 8: QLSK "Hoàn tất phân công"
async fn complete_staffing(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<Event>, ApiError> {
    Ok(Json(s.cases.complete_staffing(&p, id).await.map_err(map_error)?))
}
