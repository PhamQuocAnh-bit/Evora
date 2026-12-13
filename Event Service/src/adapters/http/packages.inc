/// Gói sự kiện cố định: danh sách (đang bán; người soạn gói thấy cả gói ngừng bán)
async fn list_packages(State(s): State<StateData>, Extension(p): Extension<Principal>) -> Result<Json<Vec<EventPackage>>, ApiError> {
    Ok(Json(s.cases.list_packages(&p).await.map_err(map_error)?))
}
async fn get_package(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<EventPackage>, ApiError> {
    Ok(Json(s.cases.get_package(&p, id).await.map_err(map_error)?))
}
/// Quản lý / admin tạo gói
async fn create_package(State(s): State<StateData>, Extension(p): Extension<Principal>, Json(i): Json<PackageInput>) -> Result<(StatusCode, Json<EventPackage>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.save_package(&p, None, i).await.map_err(map_error)?)))
}
/// Quản lý / admin sửa gói (thay toàn bộ hạng mục + công việc); ngừng bán = is_active false
async fn update_package(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<PackageInput>) -> Result<Json<EventPackage>, ApiError> {
    Ok(Json(s.cases.save_package(&p, Some(id), i).await.map_err(map_error)?))
}
/// CSKH áp dụng / bỏ gói cho hồ sơ đang lập
async fn apply_package(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<ApplyPackageInput>) -> Result<Json<EventRequest>, ApiError> {
    Ok(Json(s.cases.apply_package(&p, id, i).await.map_err(map_error)?))
}
/// CSKH: khách đồng ý gói đã áp dụng ⇒ bỏ qua đánh giá, hồ sơ "Chờ lập báo giá" + báo giá nháp theo gói (giao Quản lý gửi)
async fn accept_package(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<SubmitForEvaluation>) -> Result<Json<EventRequest>, ApiError> {
    Ok(Json(s.cases.accept_package(&p, id, i).await.map_err(map_error)?))
}
/// Quản lý duyệt hồ sơ "Chờ duyệt" ⇒ "Đã duyệt" (luồng gói: báo giá gói ghi khách đã chấp nhận)
async fn approve_request(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<EventRequest>, ApiError> {
    Ok(Json(s.cases.approve_request(&p, id).await.map_err(map_error)?))
}
/// Quản lý trả hồ sơ về CSKH bổ sung
async fn return_request(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(d): Json<ManagerDecision>) -> Result<Json<EventRequest>, ApiError> {
    Ok(Json(s.cases.return_to_sales(&p, id, d).await.map_err(map_error)?))
}
/// Quản lý từ chối hồ sơ (kèm lý do)
async fn reject_request(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(d): Json<ManagerDecision>) -> Result<Json<EventRequest>, ApiError> {
    Ok(Json(s.cases.reject_request(&p, id, d).await.map_err(map_error)?))
}
