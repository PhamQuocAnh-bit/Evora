// ---- T-403 / UC-15: sổ vấn đề / rủi ro + chuyển ghi chú công việc thành vấn đề
async fn list_issues(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Query(q): Query<IssueQuery>) -> Result<Json<Vec<Issue>>, ApiError> {
    Ok(Json(s.cases.list_issues(&p, id, q).await.map_err(map_error)?))
}
async fn create_issue(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<NewIssue>) -> Result<(StatusCode, Json<Issue>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.create_issue(&p, id, i).await.map_err(map_error)?)))
}
async fn issue_detail(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<IssueDetail>, ApiError> {
    Ok(Json(s.cases.issue_detail(&p, id).await.map_err(map_error)?))
}
async fn update_issue(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<IssueUpdate>) -> Result<Json<Issue>, ApiError> {
    Ok(Json(s.cases.update_issue(&p, id, i).await.map_err(map_error)?))
}
async fn add_issue_resolution(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<NewResolution>) -> Result<(StatusCode, Json<Issue>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.add_issue_resolution(&p, id, i).await.map_err(map_error)?)))
}
#[derive(serde::Serialize)]
struct PromotedNote {
    issue: Issue,
    note: TaskNote,
}
async fn promote_task_note(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, body: Option<Json<PromoteNote>>) -> Result<(StatusCode, Json<PromotedNote>), ApiError> {
    let input = body.map(|Json(b)| b).unwrap_or_default();
    let (issue, note) = s.cases.promote_task_note(&p, id, input).await.map_err(map_error)?;
    Ok((StatusCode::CREATED, Json(PromotedNote { issue, note })))
}
