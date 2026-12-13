    pub async fn list_tasks(
        &self,
        p: &Principal,
        event_id: Uuid,
    ) -> Result<Vec<EventTask>, EventError> {
        if !p.is_admin() && !self.repository.can_view_event(event_id, p.user_id).await? {
            return Err(EventError::Forbidden);
        }
        self.repository
            .list_tasks(event_id, p.user_id, p.is_admin())
            .await
    }
    pub async fn assign_task(
        &self,
        p: &Principal,
        id: Uuid,
        input: AssignTask,
    ) -> Result<(), EventError> {
        p.ensure_any_role(&["event_manager"])?;
        let event_id = self.repository.task_event(id).await?;
        if self.repository.event_manager(event_id).await? != p.user_id && !p.is_admin() {
            return Err(EventError::Forbidden);
        }
        self.repository.assign_task(id, p.user_id, input).await
    }
    pub async fn update_task(
        &self,
        p: &Principal,
        id: Uuid,
        input: UpdateTaskProgress,
    ) -> Result<EventTask, EventError> {
        p.ensure_any_role(&["event_staff"])?;
        if !self.repository.is_task_assignee(id, p.user_id).await? {
            return Err(EventError::Forbidden);
        }
        let old_status = self.repository.task_status(id).await?;
        if !valid_task_transition(&old_status, &input.status) {
            return Err(EventError::Conflict);
        }
        valid_task_progress(&input.status, input.progress_percent)?;
        self.repository.update_task(id, p.user_id, input).await
    }
    pub async fn create_task(
        &self,
        p: &Principal,
        id: Uuid,
        mut input: CreateTask,
    ) -> Result<EventTask, EventError> {
        p.ensure_any_role(&["event_manager"])?;
        if self.repository.event_manager(id).await? != p.user_id && !p.is_admin() {
            return Err(EventError::Forbidden);
        }
        input.title = clean_required(&input.title, "title", 200)?;
        if !matches!(
            input.phase.as_str(),
            "before_event" | "during_event" | "after_event"
        ) || !matches!(input.priority.as_str(), "low" | "medium" | "high")
        {
            return Err(EventError::Validation(
                "invalid task phase or priority".into(),
            ));
        }
        self.repository.create_task(id, p.user_id, input).await
    }
