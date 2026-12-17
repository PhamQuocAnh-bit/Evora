// Góp ý GVHD 17/12/2026: báo cáo tổng kết, dự toán công việc, kết quả công bố cho khách
async fn event_report(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<ReportView>, ApiError> {
    Ok(Json(s.cases.event_report(&p, id).await.map_err(map_error)?))
}
async fn save_event_report(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<ReportContent>) -> Result<Json<ReportView>, ApiError> {
    Ok(Json(s.cases.save_event_report(&p, id, i).await.map_err(map_error)?))
}
async fn submit_event_report(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<SubmitReport>) -> Result<Json<ReportView>, ApiError> {
    Ok(Json(s.cases.submit_event_report(&p, id, i).await.map_err(map_error)?))
}
async fn review_event_report(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<ReviewReport>) -> Result<Json<ReportView>, ApiError> {
    Ok(Json(s.cases.review_event_report(&p, id, i).await.map_err(map_error)?))
}
async fn customer_report(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<CustomerReport>, ApiError> {
    Ok(Json(s.cases.customer_report(&p, id).await.map_err(map_error)?))
}
async fn event_estimates(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<Vec<TaskEstimate>>, ApiError> {
    Ok(Json(s.cases.event_estimates(&p, id).await.map_err(map_error)?))
}
async fn task_estimates(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<TaskEstimates>, ApiError> {
    Ok(Json(s.cases.task_estimates(&p, id).await.map_err(map_error)?))
}
async fn propose_estimate(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<NewTaskEstimate>) -> Result<(StatusCode, Json<TaskEstimate>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.propose_estimate(&p, id, i).await.map_err(map_error)?)))
}
async fn review_estimate(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<CostReview>) -> Result<Json<TaskEstimate>, ApiError> {
    Ok(Json(s.cases.review_estimate(&p, id, i).await.map_err(map_error)?))
}
async fn task_output(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<TaskOutput>, ApiError> {
    Ok(Json(s.cases.task_output(&p, id).await.map_err(map_error)?))
}
async fn share_task(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<ShareTask>) -> Result<Json<TaskOutput>, ApiError> {
    Ok(Json(s.cases.share_task(&p, id, i).await.map_err(map_error)?))
}
