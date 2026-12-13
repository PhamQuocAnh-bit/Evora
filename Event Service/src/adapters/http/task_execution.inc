// ---- UC-11 (T-304): nhân viên thực hiện và cập nhật công việc
async fn my_tasks(State(s): State<StateData>, Extension(p): Extension<Principal>) -> Result<Json<Vec<TaskDetail>>, ApiError> {
    Ok(Json(s.cases.my_tasks(&p).await.map_err(map_error)?))
}
async fn task_detail(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<TaskDetail>, ApiError> {
    Ok(Json(s.cases.task_detail(&p, id).await.map_err(map_error)?))
}
async fn task_updates(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<Vec<TaskUpdate>>, ApiError> {
    Ok(Json(s.cases.task_updates(&p, id).await.map_err(map_error)?))
}
async fn start_task(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, body: Option<Json<StartTaskInput>>) -> Result<Json<EventTask>, ApiError> {
    let input = body.map(|Json(i)| i).unwrap_or_default();
    Ok(Json(s.cases.start_task(&p, id, input).await.map_err(map_error)?))
}
async fn update_task_progress(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<UpdateTaskProgress>) -> Result<Json<EventTask>, ApiError> {
    Ok(Json(s.cases.update_task_progress(&p, id, i).await.map_err(map_error)?))
}
async fn report_task_issue(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<ReportIssueInput>) -> Result<(StatusCode, Json<EventIssue>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.report_task_issue(&p, id, i).await.map_err(map_error)?)))
}
async fn create_task_report(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, body: Option<Json<CreateReportInput>>) -> Result<(StatusCode, Json<TaskReport>), ApiError> {
    let input = body.map(|Json(i)| i).unwrap_or_default();
    Ok((StatusCode::CREATED, Json(s.cases.create_task_report(&p, id, input).await.map_err(map_error)?)))
}
async fn submit_task(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<SubmitCompletionInput>) -> Result<Json<EventTask>, ApiError> {
    Ok(Json(s.cases.submit_task(&p, id, i).await.map_err(map_error)?))
}
/// Checklist cá nhân trong công việc (người được giao; chỉ dòng của mình)
async fn my_checklist(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<Vec<ChecklistItem>>, ApiError> {
    Ok(Json(s.cases.my_checklist(&p, id).await.map_err(map_error)?))
}
async fn add_checklist_item(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<ChecklistInput>) -> Result<(StatusCode, Json<ChecklistItem>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.add_checklist_item(&p, id, i).await.map_err(map_error)?)))
}
async fn update_checklist_item(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<ChecklistInput>) -> Result<Json<ChecklistItem>, ApiError> {
    Ok(Json(s.cases.update_checklist_item(&p, id, i).await.map_err(map_error)?))
}
async fn delete_checklist_item(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<StatusCode, ApiError> {
    s.cases.delete_checklist_item(&p, id).await.map_err(map_error)?;
    Ok(StatusCode::NO_CONTENT)
}
