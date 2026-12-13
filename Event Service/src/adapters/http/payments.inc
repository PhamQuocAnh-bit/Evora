// ---- T-402 / UC-14: kế hoạch thanh toán, ghi nhận, Kế toán xác nhận / từ chối, chứng từ của khách
async fn payment_view(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<PaymentView>, ApiError> {
    Ok(Json(s.cases.payment_view(&p, id).await.map_err(map_error)?))
}
async fn set_payment_plan(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<SetPaymentPlan>) -> Result<Json<PaymentView>, ApiError> {
    Ok(Json(s.cases.set_payment_plan(&p, id, i).await.map_err(map_error)?))
}
async fn record_payment(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<NewPayment>) -> Result<(StatusCode, Json<PaymentRecord>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.record_payment(&p, id, i).await.map_err(map_error)?)))
}
async fn confirm_payment(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<PaymentRecord>, ApiError> {
    Ok(Json(s.cases.confirm_payment(&p, id).await.map_err(map_error)?))
}
async fn reject_payment(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<RejectPayment>) -> Result<Json<PaymentRecord>, ApiError> {
    Ok(Json(s.cases.reject_payment(&p, id, i).await.map_err(map_error)?))
}
async fn pending_payments(State(s): State<StateData>, Extension(p): Extension<Principal>) -> Result<Json<Vec<PendingPayment>>, ApiError> {
    Ok(Json(s.cases.pending_payments(&p).await.map_err(map_error)?))
}
async fn add_installment_note(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<InstallmentNote>) -> Result<(StatusCode, Json<Installment>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.add_installment_note(&p, id, i).await.map_err(map_error)?)))
}
async fn customer_proof(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<CustomerProof>) -> Result<Json<Installment>, ApiError> {
    Ok(Json(s.cases.customer_proof(&p, id, i).await.map_err(map_error)?))
}
