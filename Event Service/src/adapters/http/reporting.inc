async fn record_cost(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<RecordCost>,
) -> Result<(StatusCode, Json<EventCost>), ApiError> {
    Ok((
        StatusCode::CREATED,
        Json(s.cases.record_cost(&p, id, i).await.map_err(map_error)?),
    ))
}
async fn list_costs(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<EventCost>>, ApiError> {
    Ok(Json(s.cases.list_costs(&p, id).await.map_err(map_error)?))
}
async fn event_summary(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<EventSummary>, ApiError> {
    Ok(Json(
        s.cases.event_summary(&p, id).await.map_err(map_error)?,
    ))
}
async fn review_event(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(input): Json<CreateEventReview>,
) -> Result<(StatusCode, Json<EventReview>), ApiError> {
    Ok((
        StatusCode::CREATED,
        Json(
            s.cases
                .review_event(&p, id, input)
                .await
                .map_err(map_error)?,
        ),
    ))
}
async fn get_event_review(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<Option<EventReview>>, ApiError> {
    Ok(Json(
        s.cases.get_event_review(&p, id).await.map_err(map_error)?,
    ))
}

/// FR-30: báo cáo tổng quan `GET /reports/overview?from=YYYY-MM-DD&to=YYYY-MM-DD`
async fn report_overview(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Query(q): Query<OverviewQuery>,
) -> Result<Json<ReportOverview>, ApiError> {
    Ok(Json(s.cases.report_overview(&p, q).await.map_err(map_error)?))
}

/// T-703: hoạt động gần đây `GET /reports/activity?limit=20&offset=0` → `{items, total, limit, offset, scope}`
async fn recent_activity(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Query(q): Query<ActivityQuery>,
) -> Result<Json<ActivityPage>, ApiError> {
    Ok(Json(s.cases.recent_activity(&p, q).await.map_err(map_error)?))
}
