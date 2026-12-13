use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode};
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    domain::{EventError, Principal},
    ports::IdentityProvider,
};

#[derive(Deserialize)]
struct Claims {
    sub: Uuid,
    #[serde(default)]
    email: String,
    /// Identity Service ghi vai trò vào access token – Event không phải gọi sang Identity mỗi request
    #[serde(default)]
    roles: Vec<String>,
    /// Quyền của các chức danh người dùng – Event kiểm tra quyền theo danh sách này
    #[serde(default)]
    perms: Vec<String>,
    exp: usize,
    iat: usize,
    iss: String,
    #[serde(default)]
    typ: String,
}

pub const TOKEN_ISSUER: &str = "event-management-auth";
pub const TOKEN_AUDIENCE: &str = "event-management-api";

pub struct JwtAuthenticator {
    secret: String,
}
impl JwtAuthenticator {
    pub fn new(secret: String) -> Self {
        Self { secret }
    }
    #[cfg_attr(not(test), allow(dead_code))]
    pub fn subject(&self, token: &str) -> Result<(Uuid, String), EventError> {
        self.claims(token).map(|claims| (claims.sub, token.to_owned()))
    }

    fn claims(&self, token: &str) -> Result<Claims, EventError> {
        let mut validation = Validation::new(Algorithm::HS256);
        validation.set_issuer(&[TOKEN_ISSUER]);
        validation.set_audience(&[TOKEN_AUDIENCE]);
        validation.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
        validation.leeway = 30;
        let data = decode::<Claims>(
            token,
            &DecodingKey::from_secret(self.secret.as_bytes()),
            &validation,
        )
        .map_err(|_| EventError::Unauthorized)?;
        let claims = data.claims;
        if claims.typ != "access" {
            return Err(EventError::Unauthorized);
        }
        let _validated_claim_fields = (claims.exp, claims.iat, &claims.iss);
        Ok(claims)
    }
}

#[async_trait::async_trait]
impl IdentityProvider for JwtAuthenticator {
    /// Người dùng và vai trò lấy từ token đã kiểm tra chữ ký; quyền sở hữu dữ liệu vẫn kiểm tra trong Event
    async fn authenticate(&self, token: &str) -> Result<Principal, EventError> {
        let claims = self.claims(token)?;
        Ok(Principal { user_id: claims.sub, email: claims.email, roles: claims.roles, authorities: claims.perms })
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
        email: String,
        exp: usize,
        iat: usize,
        iss: String,
        aud: String,
        typ: String,
    }

    #[test]
    fn validates_signature_issuer_and_expiration() {
        let key = "01234567890123456789012345678901";
        let now = Utc::now();
        let claims = TestClaims {
            sub: Uuid::new_v4(),
            email: "person@example.com".into(),
            exp: (now + Duration::minutes(5)).timestamp() as usize,
            iat: now.timestamp() as usize,
            iss: TOKEN_ISSUER.into(),
            aud: TOKEN_AUDIENCE.into(),
            typ: "access".into(),
        };
        let token = encode(
            &Header::new(Algorithm::HS256),
            &claims,
            &EncodingKey::from_secret(key.as_bytes()),
        )
        .unwrap();
        assert_eq!(
            JwtAuthenticator::new(key.into()).subject(&token).unwrap().0,
            claims.sub
        );
        assert_eq!(
            JwtAuthenticator::new("different-signing-secret-123456".into()).subject(&token),
            Err(EventError::Unauthorized)
        );
    }

    #[test]
    fn rejects_tokens_for_another_audience_or_type() {
        let key = "01234567890123456789012345678901";
        let now = Utc::now();
        let sign = |aud: &str, typ: &str| {
            let claims = TestClaims {
                sub: Uuid::new_v4(),
                email: "person@example.com".into(),
                exp: (now + Duration::minutes(5)).timestamp() as usize,
                iat: now.timestamp() as usize,
                iss: TOKEN_ISSUER.into(),
                aud: aud.into(),
                typ: typ.into(),
            };
            encode(&Header::new(Algorithm::HS256), &claims, &EncodingKey::from_secret(key.as_bytes())).unwrap()
        };
        let auth = JwtAuthenticator::new(key.into());
        assert_eq!(auth.subject(&sign("other-api", "access")), Err(EventError::Unauthorized));
        assert_eq!(auth.subject(&sign(TOKEN_AUDIENCE, "refresh")), Err(EventError::Unauthorized));
        assert!(auth.subject(&sign(TOKEN_AUDIENCE, "access")).is_ok());
    }

    #[tokio::test]
    async fn principal_roles_come_from_the_token_without_calling_identity() {
        #[derive(Serialize)]
        struct RoleClaims {
            sub: Uuid,
            email: String,
            roles: Vec<String>,
            exp: usize,
            iat: usize,
            iss: String,
            aud: String,
            typ: String,
        }
        let key = "01234567890123456789012345678901";
        let now = Utc::now();
        let claims = RoleClaims {
            sub: Uuid::new_v4(),
            email: "manager@example.com".into(),
            roles: vec!["manager".into()],
            exp: (now + Duration::minutes(5)).timestamp() as usize,
            iat: now.timestamp() as usize,
            iss: TOKEN_ISSUER.into(),
            aud: TOKEN_AUDIENCE.into(),
            typ: "access".into(),
        };
        let token = encode(&Header::new(Algorithm::HS256), &claims, &EncodingKey::from_secret(key.as_bytes())).unwrap();
        let principal = JwtAuthenticator::new(key.into()).authenticate(&token).await.unwrap();
        assert_eq!(principal.user_id, claims.sub);
        assert_eq!(principal.email, "manager@example.com");
        assert!(principal.has_role("manager"));
        assert!(!principal.has_role("admin"));
        assert_eq!(JwtAuthenticator::new(key.into()).authenticate(&(token + "x")).await.unwrap_err(), EventError::Unauthorized);
    }
}
