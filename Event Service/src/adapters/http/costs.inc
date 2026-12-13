// ---- T-401 / UC-13: dự toán theo hạng mục + khoản chi (minh chứng, duyệt)
async fn cost_estimate(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<CostEstimateView>, ApiError> {
    Ok(Json(s.cases.cost_estimate(&p, id).await.map_err(map_error)?))
}
async fn generate_estimate(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<CostEstimateView>, ApiError> {
    Ok(Json(s.cases.generate_estimate(&p, id).await.map_err(map_error)?))
}
async fn add_estimate_item(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<NewEstimateItem>) -> Result<(StatusCode, Json<CostEstimateItem>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.add_estimate_item(&p, id, i).await.map_err(map_error)?)))
}
async fn update_estimate_item(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<EstimateItemUpdate>) -> Result<Json<CostEstimateItem>, ApiError> {
    Ok(Json(s.cases.update_estimate_item(&p, id, i).await.map_err(map_error)?))
}
async fn extra_from_change(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<(StatusCode, Json<CostEstimateItem>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.extra_from_change(&p, id).await.map_err(map_error)?)))
}
async fn resubmit_cost(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<CostResubmit>) -> Result<Json<EventCost>, ApiError> {
    Ok(Json(s.cases.resubmit_cost(&p, id, i).await.map_err(map_error)?))
}
async fn review_cost(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<CostReview>) -> Result<Json<EventCost>, ApiError> {
    Ok(Json(s.cases.review_cost(&p, id, i).await.map_err(map_error)?))
}
async fn assign_cost_item(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<CostItemAssign>) -> Result<Json<EventCost>, ApiError> {
    Ok(Json(s.cases.assign_cost_item(&p, id, i).await.map_err(map_error)?))
}
