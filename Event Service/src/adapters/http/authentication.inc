async fn authenticate(
    State(s): State<StateData>,
    mut req: Request<Body>,
    next: Next,
) -> Result<Response, ApiError> {
    let token = req
        .headers()
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .ok_or_else(|| map_error(EventError::Unauthorized))?;
    let p = s.identity.authenticate(token).await.map_err(map_error)?;
    req.extensions_mut().insert(p);
    Ok(next.run(req).await)
}
