//! UC-08 (T-301): kế hoạch tổ chức – lưu nháp và gửi duyệt, mỗi thao tác trong một giao dịch, khóa theo trạng thái sự kiện.

use super::*;
use sqlx::{Postgres, Transaction, types::Json};

const PLAN_COLUMNS: &str = "id,event_id,version,status,summary,resources,submitted_by,submitted_at,reviewed_by,reviewed_at,review_note,created_at,updated_at";

fn plan_row(r: PgRow) -> EventPlan {
    EventPlan {
        id: r.get("id"),
        event_id: r.get("event_id"),
        version: r.get("version"),
        status: PlanStatus::parse(&r.get::<String, _>("status")),
        summary: r.get("summary"),
        resources: r.get::<Json<serde_json::Value>, _>("resources").0,
        submitted_by: r.get("submitted_by"),
        submitted_at: r.get("submitted_at"),
        reviewed_by: r.get("reviewed_by"),
        reviewed_at: r.get("reviewed_at"),
        review_note: r.get("review_note"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    }
}

fn phase_row(r: PgRow) -> PlanPhase {
    PlanPhase {
        id: r.get("id"),
        event_id: r.get("event_id"),
        name: r.get("name"),
        sort_order: r.get("sort_order"),
        planned_start_at: r.get("planned_start_at"),
        planned_end_at: r.get("planned_end_at"),
        objective: r.get("objective"),
        note: r.get("note"),
    }
}

/// Tổng hợp nguồn lực của mọi công việc trong sự kiện (UC-08 bước 9)
const RESOURCES_SUM: &str = "(SELECT COALESCE(jsonb_agg(r), '[]'::jsonb) FROM event_tasks t, jsonb_array_elements(t.planned_resources) r WHERE t.event_id=$1)";

/// Khóa sự kiện; chỉ lập/sửa/gửi khi sự kiện "Chờ lập kế hoạch" (gồm cả khi bị trả lại kế hoạch)
async fn lock_new_event(tx: &mut Transaction<'_, Postgres>, event_id: Uuid) -> Result<PgRow, EventError> {
    let event = sqlx::query("SELECT status,start_time,end_time FROM events WHERE id=$1 FOR UPDATE").bind(event_id).fetch_one(&mut **tx).await.map_err(db_error)?;
    if event.get::<String, _>("status") != "new" {
        return Err(EventError::Conflict);
    }
    Ok(event)
}

/// Hạng mục (id, tên) của báo giá đã chốt mà sự kiện được tạo từ đó
async fn quoted_items(tx: &mut Transaction<'_, Postgres>, event_id: Uuid) -> Result<Vec<(Uuid, String)>, EventError> {
    sqlx::query_as("SELECT q.id, q.item_name FROM quotation_items q JOIN events e ON e.quotation_id=q.quotation_id WHERE e.id=$1 ORDER BY q.line_no, q.id").bind(event_id).fetch_all(&mut **tx).await.map_err(db_error)
}

/// Kế hoạch đang soạn của sự kiện; chưa có (hoặc bản mới nhất đã bị trả lại) thì tạo phiên bản nháp mới
async fn open_draft(tx: &mut Transaction<'_, Postgres>, event_id: Uuid) -> Result<(Uuid, i32), EventError> {
    let latest = sqlx::query("SELECT id,version,status FROM event_plans WHERE event_id=$1 ORDER BY version DESC LIMIT 1 FOR UPDATE").bind(event_id).fetch_optional(&mut **tx).await.map_err(db_error)?;
    let next_version = match &latest {
        Some(row) => match PlanStatus::parse(&row.get::<String, _>("status")) {
            PlanStatus::Draft => return Ok((row.get("id"), row.get("version"))),
            PlanStatus::RevisionRequested => row.get::<i32, _>("version") + 1,
            PlanStatus::PendingApproval | PlanStatus::Approved => return Err(EventError::Conflict),
        },
        None => 1,
    };
    let id: Uuid = sqlx::query_scalar("INSERT INTO event_plans(event_id,version,status) VALUES($1,$2,'draft') RETURNING id").bind(event_id).bind(next_version).fetch_one(&mut **tx).await.map_err(db_error)?;
    Ok((id, next_version))
}

impl PgEventRepository {
    pub(super) async fn latest_plan(&self, event_id: Uuid) -> Result<Option<EventPlan>, EventError> {
        let row = sqlx::query(&format!("SELECT {PLAN_COLUMNS} FROM event_plans WHERE event_id=$1 ORDER BY version DESC LIMIT 1")).bind(event_id).fetch_optional(&self.pool).await.map_err(db_error)?;
        Ok(row.map(plan_row))
    }

    /// Team dự án: thành viên + vai trò / bộ phận (theo thứ tự tham gia)
    pub(super) async fn list_team(&self, event_id: Uuid) -> Result<Vec<TeamMember>, EventError> {
        let rows = sqlx::query("SELECT user_id, project_role, joined_at FROM event_members WHERE event_id=$1 ORDER BY joined_at, user_id").bind(event_id).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.into_iter().map(|r| TeamMember { user_id: r.get("user_id"), project_role: r.get("project_role"), joined_at: r.get("joined_at") }).collect())
    }

    pub(super) async fn list_plan_phases(&self, event_id: Uuid) -> Result<Vec<PlanPhase>, EventError> {
        let rows = sqlx::query("SELECT * FROM event_plan_phases WHERE event_id=$1 ORDER BY sort_order, created_at").bind(event_id).fetch_all(&self.pool).await.map_err(db_error)?;
        Ok(rows.into_iter().map(phase_row).collect())
    }

    /// UC-08 10a: lưu nháp – thay toàn bộ giai đoạn + công việc, KHÔNG đổi trạng thái sự kiện
    pub(super) async fn save_plan_draft(&self, event_id: Uuid, actor: Uuid, input: SavePlanInput) -> Result<(), EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let event = lock_new_event(&mut tx, event_id).await?;
        let (event_start, event_end) = (event.get("start_time"), event.get("end_time"));
        let (plan_id, _) = open_draft(&mut tx, event_id).await?;

        // Team dự án: thay toàn bộ (khi client gửi), giữ ngày tham gia của thành viên cũ
        if let Some(team) = &input.team {
            let users: Vec<Uuid> = team.iter().map(|m| m.user_id).collect();
            for member in team {
                let role = member.project_role.as_deref().map(str::trim).filter(|r| !r.is_empty());
                sqlx::query("INSERT INTO event_members(event_id,user_id,role_in_event,added_by,project_role) VALUES($1,$2,'event_staff',$3,$4) ON CONFLICT(event_id,user_id) DO UPDATE SET project_role=EXCLUDED.project_role")
                    .bind(event_id).bind(member.user_id).bind(actor).bind(role)
                    .execute(&mut *tx).await.map_err(db_error)?;
            }
            sqlx::query("DELETE FROM event_members WHERE event_id=$1 AND user_id <> ALL($2) AND ($3::uuid[] IS NULL OR user_id = ANY($3))").bind(event_id).bind(&users).bind(&input.team_base).execute(&mut *tx).await.map_err(db_error)?;
        }
        // Người được giao phải thuộc Team dự án (kiểm trên team đã lưu – kể cả khi client không gửi team)
        let members: Vec<Uuid> = sqlx::query_scalar("SELECT user_id FROM event_members WHERE event_id=$1").bind(event_id).fetch_all(&mut *tx).await.map_err(db_error)?;
        if let Some(task) = input.tasks.iter().find(|t| t.assignees().any(|u| !members.contains(&u))) {
            return Err(EventError::Validation(format!("Công việc \"{}\": người được giao phải thuộc Team dự án", task.title.trim())));
        }

        // Giai đoạn: key là id của giai đoạn đã có thì cập nhật, ngược lại tạo mới
        let existing: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM event_plan_phases WHERE event_id=$1").bind(event_id).fetch_all(&mut *tx).await.map_err(db_error)?;
        let mut phase_ids = std::collections::HashMap::new();
        for (order, phase) in input.phases.iter().enumerate() {
            let known = phase.key.parse::<Uuid>().ok().filter(|id| existing.contains(id));
            let id: Uuid = match known {
                Some(id) => sqlx::query_scalar("UPDATE event_plan_phases SET name=$2,sort_order=$3,planned_start_at=$4,planned_end_at=$5,objective=$6,note=$7,updated_at=now() WHERE id=$1 RETURNING id")
                    .bind(id).bind(phase.name.trim()).bind(order as i32 + 1).bind(phase.planned_start_at).bind(phase.planned_end_at).bind(&phase.objective).bind(&phase.note)
                    .fetch_one(&mut *tx).await.map_err(db_error)?,
                None => sqlx::query_scalar("INSERT INTO event_plan_phases(event_id,name,sort_order,planned_start_at,planned_end_at,objective,note) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id")
                    .bind(event_id).bind(phase.name.trim()).bind(order as i32 + 1).bind(phase.planned_start_at).bind(phase.planned_end_at).bind(&phase.objective).bind(&phase.note)
                    .fetch_one(&mut *tx).await.map_err(db_error)?,
            };
            phase_ids.insert(phase.key.as_str(), id);
        }

        // Công việc: id đã có thì cập nhật (giữ người thực hiện / tiến độ), không có id thì tạo mới
        let tasks_before: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM event_tasks WHERE event_id=$1").bind(event_id).fetch_all(&mut *tx).await.map_err(db_error)?;
        let mut kept_tasks = Vec::with_capacity(input.tasks.len());
        let quoted = quoted_items(&mut tx, event_id).await?;
        if let Some(task) = input.tasks.iter().find(|t| t.quotation_item_id.is_some_and(|id| !quoted.iter().any(|(known, _)| *known == id))) {
            return Err(EventError::Validation(format!("Công việc \"{}\": hạng mục không thuộc báo giá của sự kiện này", task.title.trim())));
        }
        let mut task_ids = std::collections::HashMap::new();
        let clean = |v: &Option<String>| v.as_deref().map(str::trim).filter(|t| !t.is_empty()).map(str::to_owned);
        for task in &input.tasks {
            let phase_id = task.phase_key.as_deref().and_then(|key| phase_ids.get(key).copied());
            let phase = legacy_phase(task.due_date, event_start, event_end);
            let resources = Json(&task.planned_resources);
            let (deliverable, note) = (clean(&task.deliverable), clean(&task.note));
            let id: Uuid = match task.id {
                Some(id) if tasks_before.contains(&id) => sqlx::query_scalar("UPDATE event_tasks SET title=$2,description=$3,phase_id=$4,phase=$5,priority=$6,planned_start_at=$7,due_date=$8,is_customer_visible=$9,planned_resources=$10,estimated_hours=$11,deliverable=$12,plan_note=$13,quotation_item_id=$14,requires_evidence=$15,updated_at=now() WHERE id=$1 RETURNING id")
                    .bind(id).bind(task.title.trim()).bind(&task.description).bind(phase_id).bind(phase).bind(&task.priority).bind(task.planned_start_at).bind(task.due_date).bind(task.is_customer_visible).bind(resources)
                    .bind(task.estimated_hours).bind(&deliverable).bind(&note).bind(task.quotation_item_id).bind(task.requires_evidence)
                    .fetch_one(&mut *tx).await.map_err(db_error)?,
                Some(_) => return Err(EventError::Validation("Công việc không thuộc sự kiện này".into())),
                // clock_timestamp(): cả kế hoạch lưu trong một giao dịch (now() trùng nhau) – giữ đúng thứ tự công việc theo báo giá
                None => sqlx::query_scalar("INSERT INTO event_tasks(event_id,title,description,phase_id,phase,priority,planned_start_at,due_date,is_customer_visible,planned_resources,created_by,estimated_hours,deliverable,plan_note,quotation_item_id,requires_evidence,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,clock_timestamp()) RETURNING id")
                    .bind(event_id).bind(task.title.trim()).bind(&task.description).bind(phase_id).bind(phase).bind(&task.priority).bind(task.planned_start_at).bind(task.due_date).bind(task.is_customer_visible).bind(resources).bind(actor)
                    .bind(task.estimated_hours).bind(&deliverable).bind(&note).bind(task.quotation_item_id).bind(task.requires_evidence)
                    .fetch_one(&mut *tx).await.map_err(db_error)?,
            };
            if let Some(key) = task.ref_key() {
                task_ids.insert(key, id);
            }
            kept_tasks.push(id);
        }
        // Công việc tiền nhiệm (khóa → id) và phân công nháp: người chính + người phối hợp (chưa thông báo tới khi kế hoạch được xác nhận)
        for (task, id) in input.tasks.iter().zip(&kept_tasks) {
            let predecessors: Vec<Uuid> = task.predecessor_keys.iter().filter_map(|k| task_ids.get(k).copied()).collect();
            sqlx::query("UPDATE event_tasks SET predecessor_ids=$2 WHERE id=$1").bind(id).bind(&predecessors).execute(&mut *tx).await.map_err(db_error)?;
            let people: Vec<Uuid> = task.assignees().collect();
            sqlx::query("DELETE FROM task_assignees WHERE task_id=$1 AND user_id <> ALL($2)").bind(id).bind(&people).execute(&mut *tx).await.map_err(db_error)?;
            // Hạ vai trò trước để chỉ mục "một người phụ trách chính" không vướng khi đổi người chính
            sqlx::query("UPDATE task_assignees SET assignee_role='support' WHERE task_id=$1").bind(id).execute(&mut *tx).await.map_err(db_error)?;
            for (index, user) in people.iter().enumerate() {
                let role = if index == 0 { "lead" } else { "support" };
                sqlx::query("INSERT INTO task_assignees(task_id,user_id,assigned_by,assignee_role) VALUES($1,$2,$3,$4) ON CONFLICT(task_id,user_id) DO UPDATE SET assignee_role=EXCLUDED.assignee_role")
                    .bind(id).bind(user).bind(actor).bind(role)
                    .execute(&mut *tx).await.map_err(db_error)?;
            }
            // Có người phụ trách → "Đã giao"; bỏ hết người → về "Chưa giao" (chỉ công việc chưa bắt đầu)
            let status = if people.is_empty() { "todo" } else { "assigned" };
            sqlx::query("UPDATE event_tasks SET status=$2 WHERE id=$1 AND status IN ('todo','assigned') AND progress_percent=0").bind(id).bind(status).execute(&mut *tx).await.map_err(db_error)?;
        }
        // Bỏ khỏi kế hoạch: công việc rồi giai đoạn không còn trong yêu cầu. T-309 (3): công việc đã giao người thực hiện /
        // đã có tiến độ không bị xóa ngầm – trả 422 kèm tên để QLSK giữ lại trong kế hoạch.
        let removing: Vec<RemovedTask> = sqlx::query("SELECT t.title, t.status, t.progress_percent FROM event_tasks t WHERE t.event_id=$1 AND t.id <> ALL($2)")
            .bind(event_id).bind(&kept_tasks).fetch_all(&mut *tx).await.map_err(db_error)?
            .into_iter().map(|r| RemovedTask { title: r.get("title"), status: r.get("status"), progress: r.get("progress_percent") }).collect();
        let blocked = blocked_task_removals(&removing);
        if !blocked.is_empty() {
            return Err(EventError::Validation(format!("Không bỏ được công việc đã giao người thực hiện hoặc đã có tiến độ: {}", blocked.join("; "))));
        }
        sqlx::query("DELETE FROM event_tasks WHERE event_id=$1 AND id <> ALL($2)").bind(event_id).bind(&kept_tasks).execute(&mut *tx).await.map_err(db_error)?;
        let kept_phases: Vec<Uuid> = phase_ids.values().copied().collect();
        sqlx::query("DELETE FROM event_plan_phases WHERE event_id=$1 AND id <> ALL($2)").bind(event_id).bind(&kept_phases).execute(&mut *tx).await.map_err(db_error)?;

        sqlx::query(&format!("UPDATE event_plans SET summary=$2,resources={RESOURCES_SUM},updated_at=now() WHERE id=$3"))
            .bind(event_id).bind(input.summary.as_deref().map(str::trim).filter(|s| !s.is_empty())).bind(plan_id)
            .execute(&mut *tx).await.map_err(db_error)?;
        tx.commit().await.map_err(db_error)
    }

    /// UC-08 bước 12-14: kế hoạch "Chờ xác nhận" (lưu ảnh chụp), sự kiện "Chờ xác nhận kế hoạch"
    pub(super) async fn submit_plan(&self, event_id: Uuid, actor: Uuid, outbox: Outbox<'_, PlanSubmitted>) -> Result<PlanSubmitted, EventError> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        lock_new_event(&mut tx, event_id).await?;
        let (plan_id, version) = open_draft(&mut tx, event_id).await?;
        // T-309 (1): kiểm lại đầy đủ TRÊN DỮ LIỆU ĐÃ KHÓA của chính giao dịch này (lưu nháp chạy xen phải chờ khóa sự kiện)
        let phases: Vec<PlanPhase> = sqlx::query("SELECT * FROM event_plan_phases WHERE event_id=$1 ORDER BY sort_order").bind(event_id).fetch_all(&mut *tx).await.map_err(db_error)?.into_iter().map(phase_row).collect();
        let tasks: Vec<EventTask> = sqlx::query("SELECT t.*, (SELECT p.name FROM event_plan_phases p WHERE p.id=t.phase_id) AS phase_name, (SELECT p.sort_order FROM event_plan_phases p WHERE p.id=t.phase_id) AS phase_order, (SELECT count(*) FROM task_checklist_items c WHERE c.task_id=t.id AND EXISTS(SELECT 1 FROM task_assignees ca WHERE ca.task_id=c.task_id AND ca.user_id=c.owner_id)) AS checklist_total, (SELECT count(*) FROM task_comments tc WHERE tc.task_id=t.id) AS comment_count, (SELECT count(*) FROM task_checklist_items c WHERE c.task_id=t.id AND c.is_done AND EXISTS(SELECT 1 FROM task_assignees ca WHERE ca.task_id=c.task_id AND ca.user_id=c.owner_id)) AS checklist_done, (SELECT ta.user_id FROM task_assignees ta WHERE ta.task_id=t.id AND ta.assignee_role='lead' LIMIT 1) AS lead_id FROM event_tasks t WHERE t.event_id=$1")
            .bind(event_id).fetch_all(&mut *tx).await.map_err(db_error)?.into_iter().map(task_row).collect();
        let team_size: i64 = sqlx::query_scalar("SELECT count(*) FROM event_members WHERE event_id=$1").bind(event_id).fetch_one(&mut *tx).await.map_err(db_error)?;
        let mut missing = plan_missing_items(team_size as usize, &phases, &tasks);
        missing.extend(uncovered_quotation_items(&quoted_items(&mut tx, event_id).await?, &tasks));
        if !missing.is_empty() {
            return Err(EventError::Validation(plan_missing_message(&missing)));
        }
        let plan = sqlx::query(&format!(
            "UPDATE event_plans SET status='pending_approval',submitted_by=$2,submitted_at=now(),updated_at=now(),resources={RESOURCES_SUM},
             snapshot=jsonb_build_object(
               'phases',(SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.sort_order),'[]'::jsonb) FROM event_plan_phases p WHERE p.event_id=$1),
               'tasks',(SELECT COALESCE(jsonb_agg(to_jsonb(t) || jsonb_build_object('assignees',(SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id',a.user_id,'role',a.assignee_role)),'[]'::jsonb) FROM task_assignees a WHERE a.task_id=t.id)) ORDER BY t.planned_start_at NULLS LAST,t.created_at,t.id),'[]'::jsonb) FROM event_tasks t WHERE t.event_id=$1),
               'team',(SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id',m.user_id,'project_role',m.project_role)),'[]'::jsonb) FROM event_members m WHERE m.event_id=$1))
             WHERE id=$3 AND status='draft' RETURNING {PLAN_COLUMNS}"
        ))
        .bind(event_id).bind(actor).bind(plan_id)
        .fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::Conflict)?;
        let event = sqlx::query("UPDATE events SET status='planning',updated_at=now() WHERE id=$1 AND status='new' RETURNING *").bind(event_id).fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::Conflict)?;
        let note = format!("Gửi kế hoạch phiên bản {version}");
        let plan_change = (PlanStatus::Draft.as_str(), PlanStatus::PendingApproval.as_str());
        for (entity, id, old, new) in [("event_plan", plan_id, plan_change.0, plan_change.1), ("event", event_id, EventStatus::New.as_str(), EventStatus::Planning.as_str())] {
            sqlx::query("INSERT INTO status_histories(entity_type,entity_id,old_status,new_status,actor_id,note) VALUES($1,$2,$3,$4,$5,$6)")
                .bind(entity).bind(id).bind(old).bind(new).bind(actor).bind(&note)
                .execute(&mut *tx).await.map_err(db_error)?;
        }
        let saved = PlanSubmitted { plan: plan_row(plan), event: event_row(event) };
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }

    /// UC-09: xác nhận / yêu cầu chỉnh sửa – lưu người + thời điểm + nội dung; sự kiện planning → assigned | new
    pub(super) async fn review_plan(&self, event_id: Uuid, actor: Uuid, decision: PlanDecision, note: Option<String>, outbox: Outbox<'_, PlanReviewed>) -> Result<PlanReviewed, EventError> {
        let (plan_status, event_status) = decision.outcome();
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let current: String = sqlx::query_scalar("SELECT status FROM events WHERE id=$1 FOR UPDATE").bind(event_id).fetch_one(&mut *tx).await.map_err(db_error)?;
        if current != EventStatus::Planning.as_str() {
            return Err(EventError::Conflict);
        }
        let latest = sqlx::query("SELECT id,status FROM event_plans WHERE event_id=$1 ORDER BY version DESC LIMIT 1 FOR UPDATE").bind(event_id).fetch_optional(&mut *tx).await.map_err(db_error)?;
        // T-309 (2): phải có kế hoạch mới nhất đang "Chờ xác nhận" (không có ⇒ 422, trạng thái khác ⇒ 409)
        plan_review_target(latest.as_ref().map(|row| row.get::<String, _>("status")).as_deref())?;
        let mut plan = None;
        if let Some(row) = latest {
            // Sự kiện đang chờ duyệt thì kế hoạch mới nhất phải đang "Chờ xác nhận"
            let plan_id: Uuid = row.get("id");
            let updated = sqlx::query(&format!("UPDATE event_plans SET status=$2,reviewed_by=$3,reviewed_at=now(),review_note=$4,updated_at=now() WHERE id=$1 AND status='pending_approval' RETURNING {PLAN_COLUMNS}"))
                .bind(plan_id).bind(plan_status.as_str()).bind(actor).bind(&note)
                .fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::Conflict)?;
            sqlx::query("INSERT INTO status_histories(entity_type,entity_id,old_status,new_status,actor_id,note) VALUES('event_plan',$1,$2,$3,$4,$5)")
                .bind(plan_id).bind(PlanStatus::PendingApproval.as_str()).bind(plan_status.as_str()).bind(actor).bind(&note)
                .execute(&mut *tx).await.map_err(db_error)?;
            plan = Some(plan_row(updated));
        }
        // Phân công đã nằm trong kế hoạch: xác nhận kế hoạch = hoàn tất phân công (không còn bước "Hoàn tất phân công" riêng)
        let approve = decision == PlanDecision::Approve;
        let event = sqlx::query("UPDATE events SET status=$2,updated_at=now(),staffing_completed_at=CASE WHEN $3 THEN now() ELSE staffing_completed_at END,staffing_completed_by=CASE WHEN $3 THEN $4 ELSE staffing_completed_by END WHERE id=$1 AND status='planning' RETURNING *")
            .bind(event_id).bind(event_status.as_str()).bind(approve).bind(actor)
            .fetch_optional(&mut *tx).await.map_err(db_error)?.ok_or(EventError::Conflict)?;
        let assignees: Vec<(Uuid, i64)> = if approve {
            sqlx::query("SELECT a.user_id, count(*) AS tasks FROM task_assignees a JOIN event_tasks t ON t.id=a.task_id WHERE t.event_id=$1 GROUP BY a.user_id")
                .bind(event_id).fetch_all(&mut *tx).await.map_err(db_error)?
                .into_iter().map(|r| (r.get("user_id"), r.get("tasks"))).collect()
        } else {
            Vec::new()
        };
        sqlx::query("INSERT INTO status_histories(entity_type,entity_id,old_status,new_status,actor_id,note) VALUES('event',$1,'planning',$2,$3,$4)")
            .bind(event_id).bind(event_status.as_str()).bind(actor).bind(&note)
            .execute(&mut *tx).await.map_err(db_error)?;
        let saved = PlanReviewed { plan, event: event_row(event), assignees };
        write_outbox(&mut tx, &outbox(&saved)).await?;
        tx.commit().await.map_err(db_error)?;
        Ok(saved)
    }
}
