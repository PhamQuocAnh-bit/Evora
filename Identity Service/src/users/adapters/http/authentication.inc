async fn authenticate(
    State(state): State<AppState>,
    mut request: Request<Body>,
    next: Next,
) -> Result<Response, ApiError> {
    let bearer = request
        .headers()
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .ok_or_else(|| map_error(UserError::Unauthorized))?;
    let principal = state
        .use_cases
        .authenticate(bearer)
        .await
        .map_err(map_error)?;
    request.extensions_mut().insert(principal);
    Ok(next.run(request).await)
}

fn require_internal(state: &AppState, headers: &HeaderMap) -> Result<(), ApiError> {
    let key = headers
        .get("x-internal-service-key")
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    state.use_cases.authorize_internal(key).map_err(map_error)
}

async fn internal_account_status(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<AccountStatus>, ApiError> {
    require_internal(&state, &headers)?;
    Ok(Json(state.use_cases.account_status(id).await.map_err(map_error)?))
}

async fn internal_directory(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(filter): Query<crate::users::domain::DirectoryFilter>,
) -> Result<Json<Vec<crate::users::application::DirectoryEntry>>, ApiError> {
    require_internal(&state, &headers)?;
    Ok(Json(state.use_cases.internal_directory(filter).await.map_err(map_error)?))
}
