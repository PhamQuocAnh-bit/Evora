//! Giữ xác minh hồ sơ (như giữ ghế khi đặt vé) + cập nhật tức thì.
//! - Redis riêng của Evora (REDIS_URL): khóa `evora:hold:{id}` có TTL, thao tác nguyên tử bằng SET NX / script Lua;
//!   tin cập nhật phát qua kênh `evora:live`.
//! - Không có Redis hoặc Redis lỗi: tự chuyển sang kho trong bộ nhớ (đủ cho 1 instance) – hệ thống vẫn chạy,
//!   PostgreSQL vẫn là chốt chặn cuối khi tiếp nhận.
//! Chỉ dùng khóa tiền tố `evora:` – không bao giờ FLUSH / CONFIG SET.

use std::{collections::HashMap, sync::Mutex};

use async_trait::async_trait;
use chrono::{Duration, Utc};
use tokio_stream::StreamExt;
use redis::{AsyncCommands, Script, aio::MultiplexedConnection};
use tokio::sync::{Mutex as AsyncMutex, broadcast};
use uuid::Uuid;

use crate::{
    domain::{EventError, Hold, HoldOutcome, LiveMessage},
    ports::{HoldStore, LiveBus},
};

const KEY_PREFIX: &str = "evora:hold:";
const CHANNEL: &str = "evora:live";

fn key(id: Uuid) -> String {
    format!("{KEY_PREFIX}{id}")
}

// ---------------- Kho trong bộ nhớ (dự phòng) ----------------

#[derive(Default)]
pub struct MemoryHoldStore {
    holds: Mutex<HashMap<Uuid, Hold>>,
}

impl MemoryHoldStore {
    fn active(map: &mut HashMap<Uuid, Hold>, id: Uuid) -> Option<Hold> {
        match map.get(&id) {
            Some(h) if h.until > Utc::now() => Some(h.clone()),
            Some(_) => {
                map.remove(&id);
                None
            }
            None => None,
        }
    }
}

#[async_trait]
impl HoldStore for MemoryHoldStore {
    async fn acquire(&self, request_id: Uuid, user_id: Uuid, ttl_secs: u64) -> Result<HoldOutcome, EventError> {
        let mut map = self.holds.lock().map_err(|_| EventError::Internal)?;
        if let Some(current) = Self::active(&mut map, request_id) {
            return Ok(if current.user_id == user_id { HoldOutcome::Held(current) } else { HoldOutcome::HeldByOther(current) });
        }
        let hold = Hold { request_id, user_id, until: Utc::now() + Duration::seconds(ttl_secs as i64), extensions: 0 };
        map.insert(request_id, hold.clone());
        Ok(HoldOutcome::Held(hold))
    }

    async fn extend(&self, request_id: Uuid, user_id: Uuid, ttl_secs: u64, max_extensions: u32) -> Result<HoldOutcome, EventError> {
        let mut map = self.holds.lock().map_err(|_| EventError::Internal)?;
        let Some(mut current) = Self::active(&mut map, request_id) else { return Ok(HoldOutcome::NotHeld) };
        if current.user_id != user_id {
            return Ok(HoldOutcome::HeldByOther(current));
        }
        if current.extensions >= max_extensions {
            return Ok(HoldOutcome::MaxExtended(current));
        }
        current.extensions += 1;
        current.until = Utc::now() + Duration::seconds(ttl_secs as i64);
        map.insert(request_id, current.clone());
        Ok(HoldOutcome::Held(current))
    }

    async fn release(&self, request_id: Uuid, user_id: Uuid) -> Result<(), EventError> {
        let mut map = self.holds.lock().map_err(|_| EventError::Internal)?;
        if map.get(&request_id).is_some_and(|h| h.user_id == user_id) {
            map.remove(&request_id);
        }
        Ok(())
    }

    async fn get(&self, request_id: Uuid) -> Result<Option<Hold>, EventError> {
        let mut map = self.holds.lock().map_err(|_| EventError::Internal)?;
        Ok(Self::active(&mut map, request_id))
    }

    async fn list(&self) -> Result<Vec<Hold>, EventError> {
        let map = self.holds.lock().map_err(|_| EventError::Internal)?;
        let now = Utc::now();
        Ok(map.values().filter(|h| h.until > now).cloned().collect())
    }
}

// ---------------- Kho Redis ----------------

/// Giữ: nếu đã có người khác giữ (khóa còn TTL) trả về giá trị hiện tại; chính mình giữ thì giữ nguyên; chưa ai giữ thì ghi.
const ACQUIRE_LUA: &str = r#"
local current = redis.call('GET', KEYS[1])
if current then return current end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
return ARGV[1]
"#;

/// Gia hạn: chỉ người đang giữ, chưa vượt số lần cho phép. Trả về giá trị mới hoặc mã lỗi.
const EXTEND_LUA: &str = r#"
local current = redis.call('GET', KEYS[1])
if not current then return 'NOT_HELD' end
local hold = cjson.decode(current)
if hold.user_id ~= ARGV[1] then return current end
if hold.extensions >= tonumber(ARGV[3]) then return 'MAX:' .. current end
hold.extensions = hold.extensions + 1
hold['until'] = ARGV[4]
local updated = cjson.encode(hold)
redis.call('SET', KEYS[1], updated, 'EX', ARGV[2])
return updated
"#;

/// Nhả: chỉ xóa khi đúng người đang giữ (so sánh rồi xóa – nguyên tử)
const RELEASE_LUA: &str = r#"
local current = redis.call('GET', KEYS[1])
if current and cjson.decode(current).user_id == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0
"#;

pub struct RedisHoldStore {
    client: redis::Client,
    connection: AsyncMutex<Option<MultiplexedConnection>>,
    fallback: MemoryHoldStore,
}

impl RedisHoldStore {
    pub fn new(client: redis::Client) -> Self {
        Self { client, connection: AsyncMutex::new(None), fallback: MemoryHoldStore::default() }
    }

    async fn connection(&self) -> Option<MultiplexedConnection> {
        let mut guard = self.connection.lock().await;
        if guard.is_none() {
            match self.client.get_multiplexed_tokio_connection().await {
                Ok(conn) => *guard = Some(conn),
                Err(error) => {
                    tracing::warn!(%error, "redis unavailable – using in-memory holds");
                    return None;
                }
            }
        }
        guard.clone()
    }

    async fn reset(&self) {
        *self.connection.lock().await = None;
    }

    fn parse(value: &str) -> Result<Hold, EventError> {
        serde_json::from_str(value).map_err(|_| EventError::Internal)
    }
}

#[async_trait]
impl HoldStore for RedisHoldStore {
    async fn acquire(&self, request_id: Uuid, user_id: Uuid, ttl_secs: u64) -> Result<HoldOutcome, EventError> {
        let Some(mut conn) = self.connection().await else { return self.fallback.acquire(request_id, user_id, ttl_secs).await };
        let fresh = Hold { request_id, user_id, until: Utc::now() + Duration::seconds(ttl_secs as i64), extensions: 0 };
        let payload = serde_json::to_string(&fresh).map_err(|_| EventError::Internal)?;
        let result: redis::RedisResult<String> = Script::new(ACQUIRE_LUA).key(key(request_id)).arg(&payload).arg(ttl_secs).invoke_async(&mut conn).await;
        match result {
            Ok(value) => {
                let hold = Self::parse(&value)?;
                Ok(if hold.user_id == user_id { HoldOutcome::Held(hold) } else { HoldOutcome::HeldByOther(hold) })
            }
            Err(error) => {
                tracing::warn!(%error, "redis acquire failed – fallback to memory");
                self.reset().await;
                self.fallback.acquire(request_id, user_id, ttl_secs).await
            }
        }
    }

    async fn extend(&self, request_id: Uuid, user_id: Uuid, ttl_secs: u64, max_extensions: u32) -> Result<HoldOutcome, EventError> {
        let Some(mut conn) = self.connection().await else { return self.fallback.extend(request_id, user_id, ttl_secs, max_extensions).await };
        let until = (Utc::now() + Duration::seconds(ttl_secs as i64)).to_rfc3339();
        let result: redis::RedisResult<String> = Script::new(EXTEND_LUA)
            .key(key(request_id))
            .arg(user_id.to_string())
            .arg(ttl_secs)
            .arg(max_extensions)
            .arg(until)
            .invoke_async(&mut conn)
            .await;
        match result {
            Ok(value) if value == "NOT_HELD" => Ok(HoldOutcome::NotHeld),
            Ok(value) if value.starts_with("MAX:") => Ok(HoldOutcome::MaxExtended(Self::parse(&value[4..])?)),
            Ok(value) => {
                let hold = Self::parse(&value)?;
                Ok(if hold.user_id == user_id { HoldOutcome::Held(hold) } else { HoldOutcome::HeldByOther(hold) })
            }
            Err(error) => {
                tracing::warn!(%error, "redis extend failed – fallback to memory");
                self.reset().await;
                self.fallback.extend(request_id, user_id, ttl_secs, max_extensions).await
            }
        }
    }

    async fn release(&self, request_id: Uuid, user_id: Uuid) -> Result<(), EventError> {
        self.fallback.release(request_id, user_id).await?;
        let Some(mut conn) = self.connection().await else { return Ok(()) };
        let result: redis::RedisResult<i64> = Script::new(RELEASE_LUA).key(key(request_id)).arg(user_id.to_string()).invoke_async(&mut conn).await;
        if let Err(error) = result {
            tracing::warn!(%error, "redis release failed");
            self.reset().await;
        }
        Ok(())
    }

    async fn get(&self, request_id: Uuid) -> Result<Option<Hold>, EventError> {
        let Some(mut conn) = self.connection().await else { return self.fallback.get(request_id).await };
        match conn.get::<_, Option<String>>(key(request_id)).await {
            Ok(Some(value)) => Ok(Some(Self::parse(&value)?)),
            Ok(None) => self.fallback.get(request_id).await,
            Err(error) => {
                tracing::warn!(%error, "redis get failed");
                self.reset().await;
                self.fallback.get(request_id).await
            }
        }
    }

    async fn list(&self) -> Result<Vec<Hold>, EventError> {
        let Some(mut conn) = self.connection().await else { return self.fallback.list().await };
        // SCAN (không dùng KEYS) – chỉ trong vùng khóa evora:hold:*
        let mut keys: Vec<String> = Vec::new();
        let mut cursor: u64 = 0;
        loop {
            let scanned: redis::RedisResult<(u64, Vec<String>)> =
                redis::cmd("SCAN").arg(cursor).arg("MATCH").arg(format!("{KEY_PREFIX}*")).arg("COUNT").arg(200).query_async(&mut conn).await;
            match scanned {
                Ok((next, batch)) => {
                    keys.extend(batch);
                    cursor = next;
                    if cursor == 0 {
                        break;
                    }
                }
                Err(error) => {
                    tracing::warn!(%error, "redis scan failed");
                    self.reset().await;
                    return self.fallback.list().await;
                }
            }
        }
        if keys.is_empty() {
            return Ok(vec![]);
        }
        let values: Vec<Option<String>> = conn.mget(&keys).await.unwrap_or_default();
        Ok(values.into_iter().flatten().filter_map(|v| Self::parse(&v).ok()).collect())
    }
}

// ---------------- Kênh cập nhật tức thì ----------------

/// Phát tin tới các màn hình đang mở: gửi ngay cho kết nối SSE của instance này,
/// đồng thời PUBLISH lên Redis để các instance khác (nếu có) nhận được.
pub struct Live {
    local: broadcast::Sender<String>,
    redis: Option<redis::Client>,
    instance: Uuid,
}

#[derive(serde::Serialize, serde::Deserialize)]
struct Envelope {
    origin: Uuid,
    body: String,
}

impl Live {
    pub fn new(redis: Option<redis::Client>) -> std::sync::Arc<Self> {
        let (local, _) = broadcast::channel(256);
        let live = std::sync::Arc::new(Self { local, redis, instance: Uuid::new_v4() });
        if let Some(client) = live.redis.clone() {
            let sender = live.local.clone();
            let instance = live.instance;
            // Nhận tin từ các instance khác; mất kết nối thì thử lại
            tokio::spawn(async move {
                loop {
                    match client.get_async_pubsub().await {
                        Ok(mut pubsub) => {
                            if pubsub.subscribe(CHANNEL).await.is_ok() {
                                let mut stream = pubsub.on_message();
                                while let Some(message) = stream.next().await {
                                    if let Ok(payload) = message.get_payload::<String>() {
                                        if let Ok(envelope) = serde_json::from_str::<Envelope>(&payload) {
                                            if envelope.origin != instance {
                                                let _ = sender.send(envelope.body);
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        Err(error) => tracing::debug!(%error, "redis pubsub unavailable"),
                    }
                    tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                }
            });
        }
        live
    }
}

impl LiveBus for Live {
    fn publish(&self, message: LiveMessage) {
        let Ok(body) = serde_json::to_string(&message) else { return };
        let _ = self.local.send(body.clone());
        if let Some(client) = self.redis.clone() {
            let envelope = serde_json::to_string(&Envelope { origin: self.instance, body }).unwrap_or_default();
            tokio::spawn(async move {
                if let Ok(mut conn) = client.get_multiplexed_tokio_connection().await {
                    let _: redis::RedisResult<i64> = conn.publish(CHANNEL, envelope).await;
                }
            });
        }
    }

    fn subscribe(&self) -> broadcast::Receiver<String> {
        self.local.subscribe()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn memory_hold_is_exclusive_extendable_and_released_only_by_owner() {
        let store = MemoryHoldStore::default();
        let (id, a, b) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        assert!(matches!(store.acquire(id, a, 120).await.unwrap(), HoldOutcome::Held(_)));
        assert!(matches!(store.acquire(id, b, 120).await.unwrap(), HoldOutcome::HeldByOther(h) if h.user_id == a), "người thứ hai không giữ được");
        assert!(matches!(store.extend(id, b, 120, 2).await.unwrap(), HoldOutcome::HeldByOther(_)), "chỉ người giữ được gia hạn");
        assert!(matches!(store.extend(id, a, 120, 2).await.unwrap(), HoldOutcome::Held(h) if h.extensions == 1));
        assert!(matches!(store.extend(id, a, 120, 2).await.unwrap(), HoldOutcome::Held(h) if h.extensions == 2));
        assert!(matches!(store.extend(id, a, 120, 2).await.unwrap(), HoldOutcome::MaxExtended(_)), "tối đa 2 lần gia hạn");
        store.release(id, b).await.unwrap();
        assert!(store.get(id).await.unwrap().is_some(), "người khác không nhả được");
        store.release(id, a).await.unwrap();
        assert!(store.get(id).await.unwrap().is_none());
        assert!(matches!(store.acquire(id, b, 120).await.unwrap(), HoldOutcome::Held(_)), "nhả xong người khác giữ được");
    }

    #[tokio::test]
    async fn expired_hold_is_free_again() {
        let store = MemoryHoldStore::default();
        let (id, a, b) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        store.acquire(id, a, 0).await.unwrap();
        assert!(matches!(store.acquire(id, b, 120).await.unwrap(), HoldOutcome::Held(h) if h.user_id == b), "hết hạn thì tự nhả");
    }
}
