use async_trait::async_trait;
use serde_json::Value;

use crate::auth::{
    domain::{AuthError, SocialIdentity},
    ports::FacebookVerifier,
};

const GRAPH: &str = "https://graph.facebook.com/v21.0";

/// Xác minh access token do Facebook JS SDK cấp cho trình duyệt.
/// `debug_token` (gọi bằng app access token) cho biết token có hợp lệ và được cấp cho **đúng ứng dụng này** không –
/// thiếu bước này, token lấy từ một ứng dụng Facebook khác cũng đăng nhập được.
pub struct HttpFacebookVerifier {
    client: reqwest::Client,
    app_id: String,
    app_secret: String,
}

impl HttpFacebookVerifier {
    pub fn new(app_id: String, app_secret: String) -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(8))
            .build()
            .map_err(|error| error.to_string())?;
        Ok(Self { client, app_id, app_secret })
    }

    async fn get_json(&self, url: &str, query: &[(&str, &str)]) -> Result<Value, AuthError> {
        let response = self.client.get(url).query(query).send().await.map_err(|error| {
            tracing::error!(%error, "facebook graph request failed");
            AuthError::FacebookAuthFailed
        })?;
        if !response.status().is_success() {
            tracing::warn!(status = %response.status(), "facebook graph rejected the request");
            return Err(AuthError::FacebookAuthFailed);
        }
        response.json().await.map_err(|_| AuthError::FacebookAuthFailed)
    }
}

/// Kết quả debug_token: hợp lệ và cấp cho đúng app. Trả user_id Facebook.
fn check_debug_token(info: &Value, app_id: &str) -> Result<String, AuthError> {
    let data = info.get("data").ok_or(AuthError::FacebookAuthFailed)?;
    let valid = data.get("is_valid").and_then(Value::as_bool).unwrap_or(false);
    let same_app = data.get("app_id").and_then(Value::as_str) == Some(app_id);
    match data.get("user_id").and_then(Value::as_str) {
        Some(user_id) if valid && same_app => Ok(user_id.to_owned()),
        _ => {
            tracing::warn!(valid, same_app, "facebook token rejected");
            Err(AuthError::FacebookAuthFailed)
        }
    }
}

/// Hồ sơ /me: đúng người của token, có email (Facebook chỉ trả email đã xác nhận).
fn check_profile(profile: &Value, user_id: &str) -> Result<SocialIdentity, AuthError> {
    if profile.get("id").and_then(Value::as_str) != Some(user_id) {
        return Err(AuthError::FacebookAuthFailed);
    }
    let email = profile.get("email").and_then(Value::as_str).filter(|email| !email.is_empty()).ok_or(AuthError::SocialEmailMissing)?;
    Ok(SocialIdentity { email: email.to_owned(), name: profile.get("name").and_then(Value::as_str).map(str::to_owned) })
}

#[async_trait]
impl FacebookVerifier for HttpFacebookVerifier {
    async fn verify(&self, access_token: &str) -> Result<SocialIdentity, AuthError> {
        let app_token = format!("{}|{}", self.app_id, self.app_secret);
        let debug = self
            .get_json(&format!("{GRAPH}/debug_token"), &[("input_token", access_token), ("access_token", &app_token)])
            .await?;
        let user_id = check_debug_token(&debug, &self.app_id)?;
        let profile = self
            .get_json(&format!("{GRAPH}/me"), &[("fields", "id,name,email"), ("access_token", access_token)])
            .await?;
        check_profile(&profile, &user_id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const APP: &str = "1234567890";

    #[test]
    fn accepts_valid_token_for_this_app() {
        let info = json!({ "data": { "app_id": APP, "is_valid": true, "user_id": "42", "type": "USER" } });
        assert_eq!(check_debug_token(&info, APP).unwrap(), "42");
    }

    #[test]
    fn rejects_token_of_another_app_or_invalid_token() {
        let other = json!({ "data": { "app_id": "999", "is_valid": true, "user_id": "42" } });
        assert_eq!(check_debug_token(&other, APP).unwrap_err(), AuthError::FacebookAuthFailed);
        let invalid = json!({ "data": { "app_id": APP, "is_valid": false, "user_id": "42" } });
        assert!(check_debug_token(&invalid, APP).is_err());
        assert!(check_debug_token(&json!({ "error": { "message": "bad" } }), APP).is_err());
    }

    #[test]
    fn profile_must_match_token_owner_and_have_email() {
        let ok = json!({ "id": "42", "name": "Nguyễn Văn A", "email": "a@gmail.com" });
        let identity = check_profile(&ok, "42").unwrap();
        assert_eq!(identity.email, "a@gmail.com");
        assert_eq!(identity.name.as_deref(), Some("Nguyễn Văn A"));
        assert_eq!(check_profile(&ok, "43").unwrap_err(), AuthError::FacebookAuthFailed);
        let no_email = json!({ "id": "42", "name": "Không Email" });
        assert_eq!(check_profile(&no_email, "42").unwrap_err(), AuthError::SocialEmailMissing);
    }
}
