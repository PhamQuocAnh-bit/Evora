async fn create_user(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Json(i): Json<CreateUser>,
) -> Result<(StatusCode, Json<User>), ApiError> {
    Ok((
        StatusCode::CREATED,
        Json(s.use_cases.create_user(&p, i).await.map_err(map_error)?),
    ))
}
async fn me(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
) -> Result<Json<User>, ApiError> {
    Ok(Json(s.use_cases.get_user(&p, p.user_id).await.map_err(map_error)?))
}
async fn directory(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Query(filter): Query<crate::users::domain::DirectoryFilter>,
) -> Result<Json<Vec<crate::users::application::DirectoryEntry>>, ApiError> {
    Ok(Json(s.use_cases.directory(&p, filter).await.map_err(map_error)?))
}
async fn list_users(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Query(q): Query<ListQuery>,
) -> Result<Json<Vec<User>>, ApiError> {
    Ok(Json(
        s.use_cases
            .list_users(&p, q.limit.unwrap_or(50), q.offset.unwrap_or(0))
            .await
            .map_err(map_error)?,
    ))
}
async fn get_user(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<User>, ApiError> {
    Ok(Json(s.use_cases.get_user(&p, id).await.map_err(map_error)?))
}
async fn update_user(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<UpdateProfile>,
) -> Result<Json<User>, ApiError> {
    Ok(Json(
        s.use_cases
            .update_profile(&p, id, i)
            .await
            .map_err(map_error)?,
    ))
}
async fn set_status(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<StatusInput>,
) -> Result<Json<User>, ApiError> {
    Ok(Json(
        s.use_cases
            .set_status(&p, id, i.status)
            .await
            .map_err(map_error)?,
    ))
}
async fn delete_user(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<(StatusCode, Json<Message>), ApiError> {
    s.use_cases.delete_user(&p, id).await.map_err(map_error)?;
    Ok((
        StatusCode::OK,
        Json(Message {
            message: "Đã vô hiệu hóa tài khoản",
        }),
    ))
}
async fn list_customers(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Query(q): Query<CustomerQuery>,
) -> Result<Json<CustomerPage>, ApiError> {
    Ok(Json(s.use_cases.list_customers(&p, q).await.map_err(map_error)?))
}
async fn set_customer_status(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<StatusInput>,
) -> Result<Json<User>, ApiError> {
    Ok(Json(s.use_cases.set_customer_status(&p, id, i.status).await.map_err(map_error)?))
}
async fn create_customer(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Json(i): Json<CreateCustomer>,
) -> Result<(StatusCode, Json<CustomerSummary>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.use_cases.create_customer(&p, i).await.map_err(map_error)?)))
}
async fn update_customer(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<CustomerInput>,
) -> Result<Json<CustomerSummary>, ApiError> {
    Ok(Json(s.use_cases.update_customer(&p, id, i).await.map_err(map_error)?))
}
async fn list_audit(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Query(q): Query<AuditQuery>,
) -> Result<Json<AuditPage>, ApiError> {
    Ok(Json(s.use_cases.list_audit(&p, q).await.map_err(map_error)?))
}
