// Góp ý của khách hàng trong công việc đang thực hiện
async fn task_comments(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>) -> Result<Json<TaskCommentThread>, ApiError> {
    Ok(Json(s.cases.task_comments(&p, id).await.map_err(map_error)?))
}
async fn add_task_comment(State(s): State<StateData>, Extension(p): Extension<Principal>, Path(id): Path<Uuid>, Json(i): Json<NewTaskComment>) -> Result<(StatusCode, Json<TaskComment>), ApiError> {
    Ok((StatusCode::CREATED, Json(s.cases.add_task_comment(&p, id, i).await.map_err(map_error)?)))
}
