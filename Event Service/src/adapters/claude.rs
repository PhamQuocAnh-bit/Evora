//! EV-S12: gọi Claude để gợi ý thêm công việc cho kế hoạch (SDK chính thức `anthropic`).
//! Lỗi mạng, hết hạn mức, từ chối hay trả sai schema ⇒ `AiUnavailable`: QLSK vẫn dùng gợi ý theo luật.

use std::time::Duration;

use anthropic::types::beta::messages::{BetaEffortLevel, BetaFallbacksParam, BetaMessageParam, BetaOutputConfig, MessageCreateParams};
use anthropic::{Client, ClientBuilder};
use async_trait::async_trait;
use schemars::JsonSchema;
use serde::Deserialize;
use uuid::Uuid;

use crate::domain::{AiPlanContext, AiTaskIdea, EventError, MAX_AI_TASKS};
use crate::ports::PlanAdvisor;

const MODEL: &str = "claude-opus-5-6";

pub(crate) const SYSTEM: &str = "Bạn là điều phối viên sự kiện giàu kinh nghiệm ở Việt Nam. \
Từ các hạng mục báo giá đã chốt, hãy đề xuất những công việc CÒN THIẾU để triển khai sự kiện: \
liên hệ, đặt và xác nhận nhà cung cấp, vận chuyển, lắp đặt, chạy thử, vận hành trong ngày, tháo dỡ, nghiệm thu. \
Không lặp lại việc trong existing_tasks hoặc general_tasks. Mỗi việc là một hành động cụ thể, tên ngắn bằng tiếng Việt. \
offset_days là số ngày so với ngày tổ chức: âm là trước sự kiện (tối thiểu -60), 0 là trong ngày, \
dương là sau khi sự kiện kết thúc (tối đa 7). item_id lấy đúng item_id của dòng báo giá liên quan, \
việc chung thì để null. Không bịa thêm hạng mục ngoài báo giá.";

#[derive(Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Priority {
    Low,
    Medium,
    High,
}

#[derive(Deserialize, JsonSchema)]
pub(crate) struct Idea {
    /// item_id của dòng báo giá, hoặc null nếu là việc chung
    item_id: Option<String>,
    /// Tên công việc, ngắn gọn, tiếng Việt
    title: String,
    description: Option<String>,
    /// Số ngày so với ngày tổ chức (âm = trước, 0 = trong ngày, dương = sau)
    offset_days: i32,
    estimated_hours: Option<i32>,
    priority: Priority,
}

/// Kết quả AI trả về; dùng chung cho Claude và Gemini
#[derive(Deserialize, JsonSchema)]
pub(crate) struct Ideas {
    tasks: Vec<Idea>,
}

/// Lời nhắn gửi kèm dữ liệu sự kiện, dùng chung cho mọi nhà cung cấp AI
pub(crate) fn user_prompt(context: &AiPlanContext) -> Result<String, EventError> {
    let data = serde_json::to_string(context).map_err(|_| EventError::Internal)?;
    Ok(format!("Dữ liệu sự kiện (JSON):\n{data}\n\nĐề xuất tối đa {MAX_AI_TASKS} công việc còn thiếu."))
}

impl Ideas {
    /// item_id không phải UUID ⇒ việc chung
    pub(crate) fn into_task_ideas(self) -> Vec<AiTaskIdea> {
        self.tasks
            .into_iter()
            .map(|idea| AiTaskIdea {
                item_id: idea.item_id.and_then(|id| Uuid::parse_str(id.trim()).ok()),
                title: idea.title,
                description: idea.description,
                offset_days: idea.offset_days,
                estimated_hours: idea.estimated_hours,
                priority: match idea.priority {
                    Priority::Low => "low",
                    Priority::Medium => "medium",
                    Priority::High => "high",
                }
                .into(),
            })
            .collect()
    }
}

pub struct ClaudePlanAdvisor {
    client: Client,
}

impl ClaudePlanAdvisor {
    /// Đọc khóa từ ANTHROPIC_API_KEY. Một lần gọi tối đa 60 giây, thử lại 1 lần (tổng ≤ 120 giây, giao diện chờ 130 giây).
    pub fn from_env() -> Result<Self, String> {
        Self::with_builder(ClientBuilder::from_env())
    }

    fn with_builder(builder: ClientBuilder) -> Result<Self, String> {
        let client = builder
            .timeout(Duration::from_secs(60))
            .max_retries(1)
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Self { client })
    }
}

#[async_trait]
impl PlanAdvisor for ClaudePlanAdvisor {
    async fn suggest_tasks(&self, context: &AiPlanContext) -> Result<Vec<AiTaskIdea>, EventError> {
        let prompt = user_prompt(context)?;
        let params = MessageCreateParams::new(MODEL, [BetaMessageParam::user(prompt)], 16000)
            .system(SYSTEM)
            .output_config(BetaOutputConfig::new().effort(BetaEffortLevel::Medium))
            .add_beta("server-side-fallback-2026-07-01")
            .fallbacks(BetaFallbacksParam::Default);
        let reply = self.client.beta().messages().parse::<Ideas>(params).await.map_err(|e| {
            tracing::warn!("EV-S12: gọi Claude thất bại: {e}");
            EventError::AiUnavailable
        })?;
        let ideas = reply.parsed_output.map_err(|e| {
            tracing::warn!("EV-S12: Claude không trả được gợi ý hợp lệ: {e}");
            EventError::AiUnavailable
        })?;
        Ok(ideas.into_task_ideas())
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use axum::{routing::post, Json, Router};
    use serde_json::{json, Value};

    use super::*;
    use crate::domain::AiPlanLine;

    /// Máy chủ giả lập Messages API trên cổng ngẫu nhiên: trả `reply`, ghi lại thân yêu cầu
    async fn fake_api(status: u16, reply: Value) -> (String, Arc<Mutex<Option<Value>>>) {
        let seen = Arc::new(Mutex::new(None));
        let store = seen.clone();
        let app = Router::new().route(
            "/v1/messages",
            post(move |Json(body): Json<Value>| {
                let store = store.clone();
                let reply = reply.clone();
                async move {
                    *store.lock().unwrap() = Some(body);
                    (axum::http::StatusCode::from_u16(status).unwrap(), Json(reply))
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (url, seen)
    }

    fn advisor(url: &str) -> ClaudePlanAdvisor {
        ClaudePlanAdvisor::with_builder(ClientBuilder::new().api_key("test-key").base_url(url).max_retries(0)).unwrap()
    }

    fn message(text: &str, stop: &str) -> Value {
        json!({
            "id": "msg_test", "type": "message", "role": "assistant", "model": MODEL,
            "content": [{"type": "text", "text": text}],
            "stop_reason": stop, "stop_sequence": null,
            "usage": {"input_tokens": 10, "output_tokens": 10}
        })
    }

    fn context(item: Uuid) -> AiPlanContext {
        AiPlanContext {
            event_type: "Hội nghị".into(),
            guest_count: Some(200),
            event_days: 1,
            lines: vec![AiPlanLine { item_id: item, category: "Âm thanh".into(), name: "Loa".into(), unit: Some("bộ".into()), quantity: 2, days: 1, existing_tasks: vec!["Thuê loa".into()] }],
            general_tasks: Vec::new(),
        }
    }

    #[tokio::test]
    async fn parses_structured_ideas_and_sends_schema_model_and_context() {
        let item = Uuid::new_v4();
        let out = json!({"tasks": [
            {"item_id": item.to_string(), "title": "Chạy thử âm thanh", "description": null, "offset_days": -1, "estimated_hours": 3, "priority": "high"},
            {"item_id": "không-phải-uuid", "title": "Họp tổng kết", "description": "Rút kinh nghiệm", "offset_days": 2, "estimated_hours": null, "priority": "low"}
        ]});
        let (url, seen) = fake_api(200, message(&out.to_string(), "end_turn")).await;
        let ideas = advisor(&url).suggest_tasks(&context(item)).await.unwrap();

        assert_eq!(ideas.len(), 2);
        assert_eq!((ideas[0].item_id, ideas[0].title.as_str(), ideas[0].offset_days, ideas[0].priority.as_str()), (Some(item), "Chạy thử âm thanh", -1, "high"));
        assert_eq!((ideas[1].item_id, ideas[1].estimated_hours, ideas[1].priority.as_str()), (None, None, "low"), "item_id sai dạng ⇒ việc chung");

        let body = seen.lock().unwrap().clone().expect("đã gửi yêu cầu");
        assert_eq!(body["model"], MODEL);
        assert_eq!(body["output_config"]["effort"], "medium");
        assert_eq!(body["output_config"]["format"]["type"], "json_schema");
        assert_eq!(body["fallbacks"], "default");
        let prompt = body["messages"][0]["content"].to_string();
        assert!(prompt.contains("Thuê loa") && prompt.contains(&item.to_string()), "gửi kèm hạng mục và việc đã có");
    }

    #[tokio::test]
    async fn api_error_refusal_and_bad_output_are_ai_unavailable() {
        let item = Uuid::new_v4();
        let overloaded = json!({"type": "error", "error": {"type": "overloaded_error", "message": "busy"}});
        let (url, _) = fake_api(529, overloaded).await;
        assert_eq!(advisor(&url).suggest_tasks(&context(item)).await, Err(EventError::AiUnavailable));

        let (url, _) = fake_api(200, message("", "refusal")).await;
        assert_eq!(advisor(&url).suggest_tasks(&context(item)).await, Err(EventError::AiUnavailable));

        let (url, _) = fake_api(200, message("{\"tasks\": \"không phải mảng\"}", "end_turn")).await;
        assert_eq!(advisor(&url).suggest_tasks(&context(item)).await, Err(EventError::AiUnavailable));
    }

    #[tokio::test]
    async fn unreachable_api_is_ai_unavailable() {
        assert_eq!(advisor("http://127.0.0.1:9").suggest_tasks(&context(Uuid::new_v4())).await, Err(EventError::AiUnavailable));
    }
}
