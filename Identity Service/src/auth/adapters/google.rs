use async_trait::async_trait;
use serde_json::Value;

use crate::auth::{
    domain::{AuthError, SocialIdentity},
    ports::GoogleVerifier,
};

const TOKENINFO_URL: &str = "https://oauth2.googleapis.com/tokeninfo";
const USERINFO_URL: &str = "https://www.googleapis.com/oauth2/v3/userinfo";

/// Xác minh access token do Google Identity Services cấp cho trình duyệt.
/// Phải kiểm tra `aud`/`azp` = client ID của mình: token cấp cho ứng dụng khác không được dùng ở đây.
pub struct HttpGoogleVerifier {
    client: reqwest::Client,
    client_id: String,
}

impl HttpGoogleVerifier {
    pub fn new(client_id: String) -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(8))
            .build()
            .map_err(|error| error.to_string())?;
        Ok(Self { client, client_id })
    }
}

/// Kiểm tra kết quả tokeninfo: đúng ứng dụng, email đã xác thực, còn hạn. Trả email.
fn check_tokeninfo(info: &Value, client_id: &str) -> Result<String, AuthError> {
    let field = |name: &str| info.get(name).and_then(Value::as_str);
    let audience_ok = field("aud") == Some(client_id) || field("azp") == Some(client_id);
    // tokeninfo trả email_verified dạng chuỗi "true"; userinfo trả dạng bool
    let verified = match info.get("email_verified") {
        Some(Value::Bool(value)) => *value,
        Some(Value::String(value)) => value == "true",
        _ => false,
    };
    let expires_in = field("expires_in").and_then(|value| value.parse::<i64>().ok()).unwrap_or(0);
    match field("email") {
        Some(email) if audience_ok && verified && expires_in > 0 => Ok(email.to_owned()),
        _ => {
            tracing::warn!(audience_ok, verified, expires_in, "google token rejected");
            Err(AuthError::GoogleAuthFailed)
        }
    }
}

#[async_trait]
impl GoogleVerifier for HttpGoogleVerifier {
    async fn verify(&self, access_token: &str) -> Result<SocialIdentity, AuthError> {
        let response = self
            .client
            .get(TOKENINFO_URL)
            .query(&[("access_token", access_token)])
            .send()
            .await
            .map_err(|error| {
                tracing::error!(%error, "google tokeninfo request failed");
                AuthError::GoogleAuthFailed
            })?;
        if !response.status().is_success() {
            return Err(AuthError::GoogleAuthFailed);
        }
        let info: Value = response.json().await.map_err(|_| AuthError::GoogleAuthFailed)?;
        let email = check_tokeninfo(&info, &self.client_id)?;
        // Tên hiển thị chỉ để điền hồ sơ; lấy không được vẫn đăng nhập bình thường
        let name = match self.client.get(USERINFO_URL).bearer_auth(access_token).send().await {
            Ok(response) if response.status().is_success() => response
                .json::<Value>()
                .await
                .ok()
                .and_then(|user| user.get("name").and_then(Value::as_str).map(str::to_owned)),
            _ => None,
        };
        Ok(SocialIdentity { email, name })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const CLIENT: &str = "123-abc.apps.googleusercontent.com";

    #[test]
    fn accepts_token_issued_to_this_app_with_verified_email() {
        let info = json!({ "aud": CLIENT, "azp": CLIENT, "email": "khach@gmail.com", "email_verified": "true", "expires_in": "3500" });
        assert_eq!(check_tokeninfo(&info, CLIENT).unwrap(), "khach@gmail.com");
    }

    #[test]
    fn rejects_token_issued_to_another_app() {
        let info = json!({ "aud": "other.apps.googleusercontent.com", "azp": "other.apps.googleusercontent.com", "email": "khach@gmail.com", "email_verified": "true", "expires_in": "3500" });
        assert_eq!(check_tokeninfo(&info, CLIENT).unwrap_err(), AuthError::GoogleAuthFailed);
    }

    #[test]
    fn rejects_unverified_email_or_expired_token() {
        let unverified = json!({ "aud": CLIENT, "email": "khach@gmail.com", "email_verified": "false", "expires_in": "3500" });
        assert!(check_tokeninfo(&unverified, CLIENT).is_err());
        let expired = json!({ "aud": CLIENT, "email": "khach@gmail.com", "email_verified": "true", "expires_in": "0" });
        assert!(check_tokeninfo(&expired, CLIENT).is_err());
        let no_email = json!({ "aud": CLIENT, "email_verified": "true", "expires_in": "3500" });
        assert!(check_tokeninfo(&no_email, CLIENT).is_err());
    }
}
