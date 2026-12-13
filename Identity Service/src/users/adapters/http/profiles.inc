async fn create_staff(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<CreateStaffProfile>,
) -> Result<(StatusCode, Json<StaffProfile>), ApiError> {
    Ok((
        StatusCode::CREATED,
        Json(
            s.use_cases
                .create_staff_profile(&p, id, i)
                .await
                .map_err(map_error)?,
        ),
    ))
}
async fn get_staff(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<StaffProfile>, ApiError> {
    Ok(Json(
        s.use_cases
            .get_staff_profile(&p, id)
            .await
            .map_err(map_error)?,
    ))
}
async fn create_staff_account(
    State(s): State<AppState>,
    Extension(p): Extension<Principal>,
    Json(i): Json<CreateStaff>,
) -> Result<(StatusCode, Json<StaffAccount>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.use_cases.create_staff(&p, i).await.map_err(map_error)?)))
}
