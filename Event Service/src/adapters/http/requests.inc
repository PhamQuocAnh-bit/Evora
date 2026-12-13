async fn create_request_optional(
    State(s): State<StateData>,
    headers: HeaderMap,
    Json(input): Json<CreateRequest>,
) -> Result<(StatusCode, Json<EventRequest>), ApiError> {
    let principal = if let Some(token) = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
    {
        Some(s.identity.authenticate(token).await.map_err(map_error)?)
    } else {
        None
    };
    let result = s
        .cases
        .create_request(principal.as_ref(), input)
        .await
        .map_err(map_error)?;
    Ok((StatusCode::CREATED, Json(result)))
}
async fn list_requests(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Query(page): Query<Page>,
) -> Result<Json<Vec<EventRequest>>, ApiError> {
    Ok(Json(
        s.cases
            .list_requests(&p, page.limit.unwrap_or(50), page.offset.unwrap_or(0))
            .await
            .map_err(map_error)?,
    ))
}
async fn get_request(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<EventRequest>, ApiError> {
    Ok(Json(s.cases.get_request(&p, id).await.map_err(map_error)?))
}
async fn transition_request(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<RequestTransition>,
) -> Result<Json<EventRequest>, ApiError> {
    Ok(Json(
        s.cases
            .transition_request(&p, id, i)
            .await
            .map_err(map_error)?,
    ))
}
async fn add_consultation(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<CreateConsultation>,
) -> Result<(StatusCode, Json<Consultation>), ApiError> {
    Ok((
        StatusCode::CREATED,
        Json(
            s.cases
                .add_consultation(&p, id, i)
                .await
                .map_err(map_error)?,
        ),
    ))
}
async fn list_consultations(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<Consultation>>, ApiError> {
    Ok(Json(
        s.cases
            .list_consultations(&p, id)
            .await
            .map_err(map_error)?,
    ))
}
async fn add_evaluation(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<EvaluationInput>,
) -> Result<(StatusCode, Json<RequestEvaluation>), ApiError> {
    Ok((
        StatusCode::CREATED,
        Json(s.cases.add_evaluation(&p, id, i).await.map_err(map_error)?),
    ))
}
async fn list_evaluations(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<RequestEvaluation>>, ApiError> {
    Ok(Json(
        s.cases.list_evaluations(&p, id).await.map_err(map_error)?,
    ))
}
async fn search_requests(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Query(search): Query<RequestSearch>,
) -> Result<Json<RequestPage>, ApiError> {
    Ok(Json(s.cases.search_requests(&p, search).await.map_err(map_error)?))
}
#[derive(Deserialize, Default)]
struct ReceiveInput {
    #[serde(default)]
    note: Option<String>,
}
/// UC Tiếp nhận yêu cầu
async fn receive_request(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<ReceiveInput>,
) -> Result<Json<EventRequest>, ApiError> {
    Ok(Json(s.cases.receive_request(&p, id, i.note).await.map_err(map_error)?))
}
async fn request_history(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<StatusHistory>>, ApiError> {
    Ok(Json(s.cases.request_history(&p, id).await.map_err(map_error)?))
}
// ---- Giai đoạn 1 (UC-03, UC-04): hồ sơ sự kiện, liên hệ, chuyển đánh giá, đánh giá; thông báo
async fn update_dossier(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<DossierUpdate>,
) -> Result<Json<EventRequest>, ApiError> {
    Ok(Json(s.cases.update_dossier(&p, id, i).await.map_err(map_error)?))
}
async fn add_contact(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<ContactLogInput>,
) -> Result<(StatusCode, Json<Consultation>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.add_contact(&p, id, i).await.map_err(map_error)?)))
}
async fn submit_for_evaluation(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<SubmitForEvaluation>,
) -> Result<Json<EventRequest>, ApiError> {
    Ok(Json(s.cases.submit_for_evaluation(&p, id, i).await.map_err(map_error)?))
}
async fn evaluation_draft(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<Option<RequestEvaluation>>, ApiError> {
    Ok(Json(s.cases.evaluation_draft(&p, id).await.map_err(map_error)?))
}
// Thông báo: chuyển sang Notification Service (T-310) – /api/notifications
// ---- Giữ xác minh hồ sơ (như giữ ghế) + cập nhật tức thì
async fn list_holds(State(s): State<StateData>, Extension(p): Extension<Principal>) -> Result<Json<Vec<Hold>>, ApiError> {
    Ok(Json(s.cases.list_holds(&p).await.map_err(map_error)?))
}
async fn hold_status(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<HoldStatus>, ApiError> {
    Ok(Json(s.cases.hold_status(&p, id).await.map_err(map_error)?))
}
async fn hold_request(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<HoldStatus>, ApiError> {
    Ok(Json(s.cases.hold_request(&p, id).await.map_err(map_error)?))
}
async fn extend_hold(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<HoldStatus>, ApiError> {
    Ok(Json(s.cases.extend_hold(&p, id).await.map_err(map_error)?))
}
async fn release_hold(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<HoldStatus>, ApiError> {
    Ok(Json(s.cases.release_hold(&p, id).await.map_err(map_error)?))
}
#[derive(Deserialize)]
struct LiveQuery {
    access_token: String,
}
/// SSE: EventSource của trình duyệt không gửi được header nên token đi qua query (access token ngắn hạn)
async fn live_stream(
    State(s): State<StateData>,
    Query(q): Query<LiveQuery>,
) -> Result<axum::response::sse::Sse<impl tokio_stream::Stream<Item = Result<axum::response::sse::Event, std::convert::Infallible>>>, ApiError> {
    use tokio_stream::StreamExt;
    let principal = s.identity.authenticate(&q.access_token).await.map_err(map_error)?;
    let receiver = s.cases.live_subscribe(&principal).map_err(map_error)?;
    let stream = tokio_stream::wrappers::BroadcastStream::new(receiver)
        .filter_map(|message| message.ok().map(|data| Ok(axum::response::sse::Event::default().event("update").data(data))));
    Ok(axum::response::sse::Sse::new(stream).keep_alive(axum::response::sse::KeepAlive::default()))
}
