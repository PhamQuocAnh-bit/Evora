// ---- UC-12 (T-305): QLSK theo dõi tiến độ & xác nhận hoàn thành công việc
async fn event_progress(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<EventProgress>, ApiError> {
    Ok(Json(s.cases.event_progress(&p, id).await.map_err(map_error)?))
}
async fn review_task(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<TaskReviewInput>) -> Result<Json<EventTask>, ApiError> {
    Ok(Json(s.cases.review_task(&p, id, i).await.map_err(map_error)?))
}
async fn remind_task(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, body: Option<Json<TaskReminderInput>>) -> Result<Json<EventTask>, ApiError> {
    let input = body.map(|Json(i)| i).unwrap_or_default();
    Ok(Json(s.cases.remind_task(&p, id, input).await.map_err(map_error)?))
}
async fn change_task_due(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<TaskDueDateInput>) -> Result<Json<EventTask>, ApiError> {
    Ok(Json(s.cases.change_task_due(&p, id, i).await.map_err(map_error)?))
}
async fn reassign_task(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<TaskReassignInput>) -> Result<Json<EventTask>, ApiError> {
    Ok(Json(s.cases.reassign_task(&p, id, i).await.map_err(map_error)?))
}
