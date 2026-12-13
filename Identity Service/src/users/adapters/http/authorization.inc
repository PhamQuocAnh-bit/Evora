async fn assign_role(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Path((id, code)): Path<(Uuid, String)>,
) -> Result<StatusCode, ApiError> {
    s.use_cases
        .assign_role(&p, id, &code)
        .await
        .map_err(map_error)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn remove_role(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Path((id, code)): Path<(Uuid, String)>,
) -> Result<StatusCode, ApiError> {
    s.use_cases
        .remove_role(&p, id, &code)
        .await
        .map_err(map_error)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn create_role(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Json(i): Json<CreateRole>,
) -> Result<(StatusCode, Json<Role>), ApiError> {
    Ok((
        StatusCode::CREATED,
        Json(s.use_cases.create_role(&p, i).await.map_err(map_error)?),
    ))
}
async fn list_roles(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
) -> Result<Json<Vec<Role>>, ApiError> {
    Ok(Json(s.use_cases.list_roles(&p).await.map_err(map_error)?))
}
async fn delete_role(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Path(code): Path<String>,
) -> Result<StatusCode, ApiError> {
    s.use_cases
        .delete_role(&p, &code)
        .await
        .map_err(map_error)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn create_authority(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Json(i): Json<CreateAuthority>,
) -> Result<(StatusCode, Json<Authority>), ApiError> {
    Ok((
        StatusCode::CREATED,
        Json(
            s.use_cases
                .create_authority(&p, i)
                .await
                .map_err(map_error)?,
        ),
    ))
}
async fn assign_authority(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Path((role, authority)): Path<(String, String)>,
) -> Result<StatusCode, ApiError> {
    s.use_cases
        .assign_authority(&p, &role, &authority)
        .await
        .map_err(map_error)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn remove_authority(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Path((role, authority)): Path<(String, String)>,
) -> Result<StatusCode, ApiError> {
    s.use_cases
        .remove_authority(&p, &role, &authority)
        .await
        .map_err(map_error)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn list_authorities(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
) -> Result<Json<Vec<Authority>>, ApiError> {
    Ok(Json(s.use_cases.list_authorities(&p).await.map_err(map_error)?))
}
