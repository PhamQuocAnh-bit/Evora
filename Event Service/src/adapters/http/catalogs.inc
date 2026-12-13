#[derive(Deserialize)]
struct CatalogQuery {
    #[serde(default)]
    all: bool,
}
/// Danh mục loại sự kiện, dịch vụ, trạng thái (mọi người đã đăng nhập); `?all=true`: kèm mục đang ẩn (Admin)
async fn list_catalogs(State(s): State<StateData>, Extension(p): Extension<Principal>, Query(q): Query<CatalogQuery>) -> Result<Json<Vec<CatalogItem>>, ApiError> {
    Ok(Json(s.cases.list_catalogs(&p, q.all).await.map_err(map_error)?))
}
async fn create_catalog(State(s): State<StateData>, Extension(p): Extension<Principal>, Json(i): Json<CreateCatalogItem>) -> Result<(StatusCode, Json<CatalogItem>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.create_catalog(&p, i).await.map_err(map_error)?)))
}
async fn update_catalog(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<CatalogInput>) -> Result<Json<CatalogItem>, ApiError> {
    Ok(Json(s.cases.update_catalog(&p, id, i).await.map_err(map_error)?))
}
async fn delete_catalog(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<StatusCode, ApiError> {
    s.cases.delete_catalog(&p, id).await.map_err(map_error)?;
    Ok(StatusCode::NO_CONTENT)
}
