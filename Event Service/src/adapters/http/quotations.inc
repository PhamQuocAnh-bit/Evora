async fn create_quotation(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<CreateQuotation>,
) -> Result<(StatusCode, Json<Quotation>), ApiError> {
    Ok((
        StatusCode::CREATED,
        Json(
            s.cases
                .create_quotation(&p, id, i)
                .await
                .map_err(map_error)?,
        ),
    ))
}
async fn list_quotations(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<Quotation>>, ApiError> {
    Ok(Json(
        s.cases.list_quotations(&p, id).await.map_err(map_error)?,
    ))
}
async fn send_quotation(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
) -> Result<Json<Quotation>, ApiError> {
    Ok(Json(
        s.cases.send_quotation(&p, id).await.map_err(map_error)?,
    ))
}
async fn respond_quotation(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<QuotationResponseInput>,
) -> Result<(StatusCode, Json<QuotationResponse>), ApiError> {
    Ok((
        StatusCode::CREATED,
        Json(
            s.cases
                .respond_quotation(&p, id, i)
                .await
                .map_err(map_error)?,
        ),
    ))
}
/// UC-05 8a: sửa báo giá nháp
async fn update_quotation(
    State(s): State<StateData>,
    Extension(p): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(i): Json<CreateQuotation>,
) -> Result<Json<Quotation>, ApiError> {
    Ok(Json(s.cases.update_quotation(&p, id, i).await.map_err(map_error)?))
}
