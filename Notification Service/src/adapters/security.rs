//! Xác thực access token do Identity Service phát (HS256, cùng issuer/audience với Event/File Service).
//! Quyền (`perms`) trong token dùng để đọc thông báo gửi theo quyền (recipient_permission).

use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode};
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    domain::{NotifyError, Principal},
    ports::Authenticator,
};

pub const TOKEN_ISSUER: &str = "event-management-auth";
pub const TOKEN_AUDIENCE: &str = "event-management-api";

#[derive(Deserialize)]
struct Claims {
    sub: Uuid,
    #[serde(default)]
    perms: Vec<String>,
    #[serde(default)]
    typ: String,
}

pub struct JwtAuthenticator {
    secret: String,
}
impl JwtAuthenticator {
    pub fn new(secret: String) -> Self {
        Self { secret }
    }
}

#[async_trait::async_trait]
impl Authenticator for JwtAuthenticator {
    async fn authenticate(&self, token: &str) -> Result<Principal, NotifyError> {
        let mut validation = Validation::new(Algorithm::HS256);
        validation.set_issuer(&[TOKEN_ISSUER]);
        validation.set_audience(&[TOKEN_AUDIENCE]);
        validation.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
        validation.leeway = 30;
        let claims = decode::<Claims>(token, &DecodingKey::from_secret(self.secret.as_bytes()), &validation).map_err(|_| NotifyError::Unauthorized)?.claims;
        if claims.typ != "access" {
            return Err(NotifyError::Unauthorized);
        }
        Ok(Principal { user_id: claims.sub, permissions: claims.perms })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{Duration, Utc};
    use jsonwebtoken::{EncodingKey, Header, encode};
    use serde::Serialize;

    #[derive(Serialize)]
    struct TestClaims {
        sub: Uuid,
        exp: usize,
        iss: String,
        aud: String,
        typ: String,
        perms: Vec<String>,
    }

    #[tokio::test]
    async fn accepts_only_signed_access_tokens_and_reads_permissions() {
        let key = "01234567890123456789012345678901";
        let sign = |aud: &str, typ: &str, minutes: i64| {
            let claims = TestClaims { sub: Uuid::new_v4(), exp: (Utc::now() + Duration::minutes(minutes)).timestamp() as usize, iss: TOKEN_ISSUER.into(), aud: aud.into(), typ: typ.into(), perms: vec!["request.process".into()] };
            encode(&Header::new(Algorithm::HS256), &claims, &EncodingKey::from_secret(key.as_bytes())).unwrap()
        };
        let auth = JwtAuthenticator::new(key.into());
        assert_eq!(auth.authenticate(&sign(TOKEN_AUDIENCE, "access", 5)).await.unwrap().permissions, vec!["request.process".to_owned()]);
        assert_eq!(auth.authenticate(&sign(TOKEN_AUDIENCE, "refresh", 5)).await.unwrap_err(), NotifyError::Unauthorized);
        assert_eq!(auth.authenticate(&sign("other-api", "access", 5)).await.unwrap_err(), NotifyError::Unauthorized);
        assert_eq!(auth.authenticate(&sign(TOKEN_AUDIENCE, "access", -10)).await.unwrap_err(), NotifyError::Unauthorized);
        assert_eq!(JwtAuthenticator::new("another-secret-another-secret-xx".into()).authenticate(&sign(TOKEN_AUDIENCE, "access", 5)).await.unwrap_err(), NotifyError::Unauthorized);
    }
}
