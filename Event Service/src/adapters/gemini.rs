//! EV-S12: gọi Gemini (REST `generateContent`) để gợi ý thêm công việc cho kế hoạch.
//! Cùng prompt, cùng dữ liệu gửi đi và cùng luật hậu kiểm với adapter Claude; lõi không biết đang dùng AI nào.
//! Lỗi mạng, hết hạn mức, bị chặn, bị cắt hay trả sai schema ⇒ `AiUnavailable`: QLSK vẫn dùng gợi ý theo luật.

use std::time::Duration;

use async_trait::async_trait;
use serde_json::{json, Value};

use super::claude::{user_prompt, Ideas, SYSTEM};
use crate::domain::{AiPlanContext, AiTaskIdea, EventError};
use crate::ports::PlanAdvisor;

pub const DEFAULT_MODEL: &str = "gemini-3.5-flash-lite";
const DEFAULT_BASE_URL: &str = "https://generativelanguage.googleapis.com";

pub struct GeminiPlanAdvisor {
    http: reqwest::Client,
    base_url: String,
    api_key: String,
    model: String,
}

impl GeminiPlanAdvisor {
    /// Đọc GEMINI_API_KEY, GEMINI_MODEL (mặc định `gemini-3.5-flash-lite`: trả lời vài giây; bản flash lớn hơn có thể chậm quá giới hạn 55 giây). Một lần gọi tối đa 55 giây,
    /// thử lại 1 lần khi quá tải (tổng ≤ 120 giây, giao diện chờ 130 giây).
    pub fn from_env() -> Result<Self, String> {
        let key = std::env::var("GEMINI_API_KEY").unwrap_or_default();
        let model = std::env::var("GEMINI_MODEL").ok().filter(|m| !m.trim().is_empty()).unwrap_or_else(|| DEFAULT_MODEL.into());
        Self::new(DEFAULT_BASE_URL, &key, &model)
    }

    fn new(base_url: &str, api_key: &str, model: &str) -> Result<Self, String> {
        let api_key = api_key.trim();
        if api_key.is_empty() {
            return Err("thiếu GEMINI_API_KEY".into());
        }
        let model = model.trim();
        // Tên model nằm trong URL: chỉ nhận chữ, số và . - _
        if model.is_empty() || !model.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')) {
            return Err(format!("GEMINI_MODEL không hợp lệ: {model:?}"));
        }
        let http = reqwest::Client::builder().timeout(Duration::from_secs(55)).build().map_err(|e| e.to_string())?;
        Ok(Self { http, base_url: base_url.trim_end_matches('/').into(), api_key: api_key.into(), model: model.into() })
    }

    pub fn model(&self) -> &str {
        &self.model
    }

    async fn call(&self, body: &Value) -> Result<Value, EventError> {
        let url = format!("{}/v1beta/models/{}:generateContent", self.base_url, self.model);
        let mut retried = false;
        loop {
            let reply = self.http.post(&url).header("x-goog-api-key", &self.api_key).json(body).send().await.map_err(|e| {
                // reqwest không in header, nên khóa không lọt vào log
                tracing::warn!("EV-S12: gọi Gemini thất bại: {}", error_chain(&e.without_url()));
                EventError::AiUnavailable
            })?;
            let status = reply.status();
            if status.is_success() {
                return reply.json::<Value>().await.map_err(|e| {
                    tracing::warn!("EV-S12: Gemini trả dữ liệu không đọc được: {}", e.without_url());
                    EventError::AiUnavailable
                });
            }
            let retryable = status.as_u16() == 429 || status.is_server_error();
            if retryable && !retried {
                retried = true;
                tokio::time::sleep(Duration::from_secs(2)).await;
                continue;
            }
            let detail = reply.json::<Value>().await.ok().and_then(|v| v["error"]["message"].as_str().map(str::to_owned)).unwrap_or_default();
            tracing::warn!("EV-S12: Gemini trả lỗi HTTP {status}: {detail}");
            return Err(EventError::AiUnavailable);
        }
    }
}

/// Nối các nguyên nhân lỗi (timeout, DNS, TLS...) để log đủ ý; reqwest không in header nên khóa không lọt ra
fn error_chain(error: &dyn std::error::Error) -> String {
    let mut text = error.to_string();
    let mut source = error.source();
    while let Some(cause) = source {
        text.push_str(": ");
        text.push_str(&cause.to_string());
        source = cause.source();
    }
    text
}

/// Schema cho `responseSchema` (tập con OpenAPI của Gemini), khớp với `Ideas`
fn response_schema() -> Value {
    json!({
        "type": "OBJECT",
        "properties": {
            "tasks": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "item_id": {"type": "STRING", "nullable": true, "description": "item_id của dòng báo giá, hoặc null nếu là việc chung"},
                        "title": {"type": "STRING", "description": "Tên công việc, ngắn gọn, tiếng Việt"},
                        "description": {"type": "STRING", "nullable": true},
                        "offset_days": {"type": "INTEGER", "description": "Số ngày so với ngày tổ chức (âm = trước, 0 = trong ngày, dương = sau)"},
                        "estimated_hours": {"type": "INTEGER", "nullable": true},
                        "priority": {"type": "STRING", "enum": ["low", "medium", "high"]}
                    },
                    "required": ["title", "offset_days", "priority"],
                    "propertyOrdering": ["item_id", "title", "description", "offset_days", "estimated_hours", "priority"]
                }
            }
        },
        "required": ["tasks"]
    })
}

/// Lấy chữ AI trả về; bị chặn, bị cắt (MAX_TOKENS) hay không có kết quả ⇒ `AiUnavailable`
fn reply_text(reply: &Value) -> Result<String, EventError> {
    if let Some(reason) = reply["promptFeedback"]["blockReason"].as_str() {
        tracing::warn!("EV-S12: Gemini chặn yêu cầu ({reason})");
        return Err(EventError::AiUnavailable);
    }
    let candidate = &reply["candidates"][0];
    let finish = candidate["finishReason"].as_str().unwrap_or("");
    if finish != "STOP" {
        tracing::warn!("EV-S12: Gemini dừng bất thường (finishReason={finish:?})");
        return Err(EventError::AiUnavailable);
    }
    let text: String = candidate["content"]["parts"]
        .as_array()
        .map(|parts| parts.iter().filter(|p| p["thought"].as_bool() != Some(true)).filter_map(|p| p["text"].as_str()).collect())
        .unwrap_or_default();
    if text.trim().is_empty() {
        tracing::warn!("EV-S12: Gemini không trả nội dung");
        return Err(EventError::AiUnavailable);
    }
    Ok(text)
}

#[async_trait]
impl PlanAdvisor for GeminiPlanAdvisor {
    async fn suggest_tasks(&self, context: &AiPlanContext) -> Result<Vec<AiTaskIdea>, EventError> {
        let body = json!({
            "systemInstruction": {"parts": [{"text": SYSTEM}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt(context)?}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "responseSchema": response_schema(),
                "maxOutputTokens": 16000
            }
        });
        let reply = self.call(&body).await?;
        let text = reply_text(&reply)?;
        let ideas: Ideas = serde_json::from_str(&text).map_err(|e| {
            tracing::warn!("EV-S12: Gemini trả sai schema: {e}");
            EventError::AiUnavailable
        })?;
        Ok(ideas.into_task_ideas())
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use axum::extract::Path;
    use axum::http::{HeaderMap, StatusCode};
    use axum::{routing::post, Json, Router};
    use uuid::Uuid;

    use super::*;
    use crate::domain::AiPlanLine;

    type Seen = Arc<Mutex<Vec<(String, Option<String>, Value)>>>;

    /// Máy chủ giả lập Gemini trên cổng ngẫu nhiên: trả lần lượt các `replies`, ghi lại (đường dẫn, khóa, thân yêu cầu)
    async fn fake_api(replies: Vec<(u16, Value)>) -> (String, Seen) {
        let seen: Seen = Arc::new(Mutex::new(Vec::new()));
        let store = seen.clone();
        let replies = Arc::new(Mutex::new(replies));
        let app = Router::new().route(
            "/v1beta/models/{target}",
            post(move |Path(target): Path<String>, headers: HeaderMap, Json(body): Json<Value>| {
                let store = store.clone();
                let replies = replies.clone();
                async move {
                    let key = headers.get("x-goog-api-key").and_then(|v| v.to_str().ok()).map(str::to_owned);
                    store.lock().unwrap().push((target, key, body));
                    let mut queue = replies.lock().unwrap();
                    let (status, reply) = if queue.len() > 1 { queue.remove(0) } else { queue[0].clone() };
                    (StatusCode::from_u16(status).unwrap(), Json(reply))
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (url, seen)
    }

    fn advisor(url: &str) -> GeminiPlanAdvisor {
        GeminiPlanAdvisor::new(url, "test-key", "gemini-test").unwrap()
    }

    fn answer(text: &str, finish: &str) -> Value {
        json!({
            "candidates": [{"content": {"role": "model", "parts": [{"text": text}]}, "finishReason": finish, "index": 0}],
            "usageMetadata": {"promptTokenCount": 10, "candidatesTokenCount": 10, "totalTokenCount": 20}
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
    async fn parses_structured_ideas_and_sends_key_model_schema_and_context() {
        let item = Uuid::new_v4();
        let out = json!({"tasks": [
            {"item_id": item.to_string(), "title": "Chạy thử âm thanh", "description": null, "offset_days": -1, "estimated_hours": 3, "priority": "high"},
            {"item_id": null, "title": "Họp tổng kết", "offset_days": 2, "priority": "low"}
        ]});
        let (url, seen) = fake_api(vec![(200, answer(&out.to_string(), "STOP"))]).await;
        let ideas = advisor(&url).suggest_tasks(&context(item)).await.unwrap();

        assert_eq!(ideas.len(), 2);
        assert_eq!((ideas[0].item_id, ideas[0].title.as_str(), ideas[0].offset_days, ideas[0].priority.as_str()), (Some(item), "Chạy thử âm thanh", -1, "high"));
        assert_eq!((ideas[1].item_id, ideas[1].description.clone(), ideas[1].estimated_hours), (None, None, None), "trường thiếu ⇒ None");

        let calls = seen.lock().unwrap().clone();
        let (target, key, body) = &calls[0];
        assert_eq!(target, "gemini-test:generateContent");
        assert_eq!(key.as_deref(), Some("test-key"), "khóa đi trong header, không nằm trên URL");
        assert_eq!(body["generationConfig"]["responseMimeType"], "application/json");
        assert_eq!(body["generationConfig"]["responseSchema"]["properties"]["tasks"]["type"], "ARRAY");
        assert!(body["systemInstruction"]["parts"][0]["text"].as_str().unwrap().contains("điều phối viên sự kiện"));
        let prompt = body["contents"][0]["parts"][0]["text"].as_str().unwrap();
        assert!(prompt.contains("Thuê loa") && prompt.contains(&item.to_string()), "gửi kèm hạng mục và việc đã có");
        assert!(!prompt.contains("price") && !prompt.contains("customer"), "không gửi giá hay thông tin khách");
    }

    #[tokio::test]
    async fn retries_once_when_overloaded() {
        let out = json!({"tasks": [{"item_id": null, "title": "Họp tổng kết", "offset_days": 1, "priority": "medium"}]});
        let busy = json!({"error": {"code": 503, "message": "overloaded", "status": "UNAVAILABLE"}});
        let (url, seen) = fake_api(vec![(503, busy), (200, answer(&out.to_string(), "STOP"))]).await;
        let ideas = advisor(&url).suggest_tasks(&context(Uuid::new_v4())).await.unwrap();
        assert_eq!(ideas.len(), 1);
        assert_eq!(seen.lock().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn errors_blocks_truncation_and_bad_output_are_ai_unavailable() {
        let ctx = context(Uuid::new_v4());
        let bad_key = json!({"error": {"code": 400, "message": "API key not valid", "status": "INVALID_ARGUMENT"}});
        let (url, seen) = fake_api(vec![(400, bad_key)]).await;
        assert_eq!(advisor(&url).suggest_tasks(&ctx).await, Err(EventError::AiUnavailable));
        assert_eq!(seen.lock().unwrap().len(), 1, "lỗi 4xx không thử lại");

        let (url, seen) = fake_api(vec![(429, json!({"error": {"code": 429, "message": "quota"}}))]).await;
        assert_eq!(advisor(&url).suggest_tasks(&ctx).await, Err(EventError::AiUnavailable));
        assert_eq!(seen.lock().unwrap().len(), 2, "hết hạn mức: thử lại đúng 1 lần");

        let (url, _) = fake_api(vec![(200, json!({"promptFeedback": {"blockReason": "SAFETY"}}))]).await;
        assert_eq!(advisor(&url).suggest_tasks(&ctx).await, Err(EventError::AiUnavailable));

        let (url, _) = fake_api(vec![(200, answer("{\"tasks\": [{\"title\": \"Chạy", "MAX_TOKENS"))]).await;
        assert_eq!(advisor(&url).suggest_tasks(&ctx).await, Err(EventError::AiUnavailable));

        let (url, _) = fake_api(vec![(200, answer("{\"tasks\": \"không phải mảng\"}", "STOP"))]).await;
        assert_eq!(advisor(&url).suggest_tasks(&ctx).await, Err(EventError::AiUnavailable));
    }

    #[tokio::test]
    async fn unreachable_api_is_ai_unavailable() {
        assert_eq!(advisor("http://127.0.0.1:9").suggest_tasks(&context(Uuid::new_v4())).await, Err(EventError::AiUnavailable));
    }

    /// Gọi Gemini thật bằng khóa trong `.env`. Mặc định bỏ qua; chạy tay:
    /// `cargo test live_gemini -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "gọi Gemini thật, cần GEMINI_API_KEY"]
    async fn live_gemini_suggests_tasks() {
        let _ = dotenvy::dotenv();
        let _ = tracing_subscriber::fmt().with_test_writer().try_init();
        let advisor = GeminiPlanAdvisor::from_env().expect("cần GEMINI_API_KEY trong .env");
        let stage = Uuid::new_v4();
        let ctx = AiPlanContext {
            event_type: "Tiệc cưới".into(),
            guest_count: Some(300),
            event_days: 1,
            lines: vec![
                AiPlanLine { item_id: Uuid::new_v4(), category: "Âm thanh".into(), name: "Dàn loa line array".into(), unit: Some("bộ".into()), quantity: 1, days: 1, existing_tasks: vec!["Thuê dàn loa".into()] },
                AiPlanLine { item_id: stage, category: "Sân khấu".into(), name: "Sân khấu 8x4m".into(), unit: Some("cái".into()), quantity: 1, days: 1, existing_tasks: Vec::new() },
            ],
            general_tasks: vec!["Họp khởi động với khách".into()],
        };
        let ideas = advisor.suggest_tasks(&ctx).await.expect("Gemini phải trả gợi ý hợp lệ (xem log WARN ở trên nếu lỗi)");
        println!("model {}: {} việc", advisor.model(), ideas.len());
        for idea in &ideas {
            println!("  [{:>3}] {:<6} {}{}", idea.offset_days, idea.priority, idea.title, if idea.item_id.is_some() { " (gắn hạng mục)" } else { "" });
        }
        assert!(!ideas.is_empty(), "phải có ít nhất một gợi ý");
        assert!(ideas.iter().all(|i| ["low", "medium", "high"].contains(&i.priority.as_str())));
    }

    #[test]
    fn rejects_missing_key_and_unsafe_model_name() {
        assert!(GeminiPlanAdvisor::new(DEFAULT_BASE_URL, "  ", DEFAULT_MODEL).is_err());
        assert!(GeminiPlanAdvisor::new(DEFAULT_BASE_URL, "k", "../evil?x=").is_err());
        assert_eq!(GeminiPlanAdvisor::new(DEFAULT_BASE_URL, "k", " gemini-3.6-flash ").unwrap().model(), "gemini-3.6-flash");
    }
}
