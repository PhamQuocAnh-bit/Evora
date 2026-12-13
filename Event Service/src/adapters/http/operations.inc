// ---- GĐ6 (góp ý GVHD 16/11/2026): mẫu báo giá, milestone, yêu cầu thay đổi, ghi chú công việc, ngân sách gói, lịch / Gantt
async fn list_templates(State(s): State<StateData>, Extension(p): Extension<Principal>) -> Result<Json<Vec<EventTemplate>>, ApiError> {
    Ok(Json(s.cases.list_templates(&p).await.map_err(map_error)?))
}
async fn list_milestones(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<Vec<Milestone>>, ApiError> {
    Ok(Json(s.cases.list_milestones(&p, id).await.map_err(map_error)?))
}
async fn create_milestone(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<MilestoneInput>) -> Result<(StatusCode, Json<Vec<Milestone>>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.create_milestone(&p, id, i).await.map_err(map_error)?)))
}
async fn default_milestones(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<(StatusCode, Json<Vec<Milestone>>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.default_milestones(&p, id).await.map_err(map_error)?)))
}
async fn update_milestone(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<MilestoneUpdate>) -> Result<Json<Milestone>, ApiError> {
    Ok(Json(s.cases.update_milestone(&p, id, i).await.map_err(map_error)?))
}
async fn delete_milestone(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<StatusCode, ApiError> {
    s.cases.delete_milestone(&p, id).await.map_err(map_error)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn list_change_requests(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<Vec<ChangeRequest>>, ApiError> {
    Ok(Json(s.cases.list_change_requests(&p, id).await.map_err(map_error)?))
}
async fn create_change_request(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<NewChangeRequest>) -> Result<(StatusCode, Json<ChangeRequest>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.create_change_request(&p, id, i).await.map_err(map_error)?)))
}
async fn change_messages(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<Vec<ChangeMessage>>, ApiError> {
    Ok(Json(s.cases.change_messages(&p, id).await.map_err(map_error)?))
}
async fn add_change_message(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<MessageInput>) -> Result<(StatusCode, Json<ChangeMessage>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.add_change_message(&p, id, i).await.map_err(map_error)?)))
}
async fn decide_change_request(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<ChangeDecision>) -> Result<Json<ChangeRequest>, ApiError> {
    Ok(Json(s.cases.decide_change_request(&p, id, i).await.map_err(map_error)?))
}
async fn list_task_notes(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<Vec<TaskNote>>, ApiError> {
    Ok(Json(s.cases.list_task_notes(&p, id).await.map_err(map_error)?))
}
async fn add_task_note(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<NewTaskNote>) -> Result<(StatusCode, Json<TaskNote>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.add_task_note(&p, id, i).await.map_err(map_error)?)))
}
async fn resolve_task_note(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<ResolveNote>) -> Result<Json<TaskNote>, ApiError> {
    Ok(Json(s.cases.resolve_task_note(&p, id, i).await.map_err(map_error)?))
}
async fn budget_view(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<BudgetView>, ApiError> {
    Ok(Json(s.cases.budget_view(&p, id).await.map_err(map_error)?))
}
async fn set_budgets(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<SetBudgets>) -> Result<Json<BudgetView>, ApiError> {
    Ok(Json(s.cases.set_budgets(&p, id, i).await.map_err(map_error)?))
}
async fn task_costs(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<crate::application::TaskCosts>, ApiError> {
    Ok(Json(s.cases.task_costs(&p, id).await.map_err(map_error)?))
}
async fn record_task_cost(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<TaskCostInput>) -> Result<(StatusCode, Json<EventCost>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.record_task_cost(&p, id, i).await.map_err(map_error)?)))
}
async fn schedule(State(s): State<StateData>, Extension(p): Extension<Principal>, Query(q): Query<ScheduleQuery>) -> Result<Json<ScheduleView>, ApiError> {
    Ok(Json(s.cases.schedule(&p, q).await.map_err(map_error)?))
}
