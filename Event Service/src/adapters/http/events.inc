async fn create_event(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<CreateEventInput>,
) -> Result<(StatusCode, Json<Event>), ApiError> {
    Ok((
        StatusCode::CREATED,
        Json(
            s.cases
                .create_event(&p, id, i.quotation_id, i.event)
                .await
                .map_err(map_error)?,
        ),
    ))
}
async fn list_events(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Query(page): Query<Page>,
) -> Result<Json<Vec<Event>>, ApiError> {
    Ok(Json(
        s.cases
            .list_events(&p, page.limit.unwrap_or(50), page.offset.unwrap_or(0))
            .await
            .map_err(map_error)?,
    ))
}
async fn get_event(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<Event>, ApiError> {
    Ok(Json(s.cases.get_event(&p, id).await.map_err(map_error)?))
}
async fn update_event(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(input): Json<UpdateEvent>,
) -> Result<Json<Event>, ApiError> {
    Ok(Json(
        s.cases
            .update_event(&p, id, input)
            .await
            .map_err(map_error)?,
    ))
}
async fn transition_event(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<EventTransition>,
) -> Result<Json<Event>, ApiError> {
    Ok(Json(
        s.cases
            .transition_event(&p, id, i)
            .await
            .map_err(map_error)?,
    ))
}
async fn add_member(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<AddMember>,
) -> Result<StatusCode, ApiError> {
    s.cases.add_member(&p, id, i).await.map_err(map_error)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn event_history(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<StatusHistory>>, ApiError> {
    Ok(Json(s.cases.event_history(&p, id).await.map_err(map_error)?))
}
/// Đội ngũ sự kiện (nhân sự nội bộ)
async fn event_team(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<Vec<TeamMember>>, ApiError> {
    Ok(Json(s.cases.event_team(&p, id).await.map_err(map_error)?))
}
