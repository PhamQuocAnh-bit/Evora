use argon2::{
    Argon2, PasswordHash, PasswordHasher as _, PasswordVerifier as _, password_hash::SaltString,
};
use chrono::{Duration, Utc};
use jsonwebtoken::{Algorithm, DecodingKey, EncodingKey, Header, Validation, decode, encode};
use rand::rngs::OsRng;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::auth::{
    domain::{AccessClaims, AuthError, TOKEN_AUDIENCE, TOKEN_ISSUER},
    ports::{PasswordHasher, TokenService},
};

pub struct Argon2PasswordHasher;

impl PasswordHasher for Argon2PasswordHasher {
    fn hash(&self, password: &str) -> Result<String, AuthError> {
        let salt = SaltString::generate(&mut OsRng);
        Argon2::default()
            .hash_password(password.as_bytes(), &salt)
            .map(|hash| hash.to_string())
            .map_err(|_| AuthError::Internal)
    }
    fn verify(&self, password: &str, hash: &str) -> Result<bool, AuthError> {
        let parsed = PasswordHash::new(hash).map_err(|_| AuthError::Internal)?;
        Ok(Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .is_ok())
    }
}

pub struct JwtTokenService {
    secret: String,
    access_ttl_minutes: i64,
    refresh_ttl_days: i64,
}

impl JwtTokenService {
    pub fn new(secret: String, access_ttl_minutes: i64, refresh_ttl_days: i64) -> Self {
        Self {
            secret,
            access_ttl_minutes,
            refresh_ttl_days,
        }
    }
}

impl TokenService for JwtTokenService {
    fn issue(&self, user_id: Uuid, email: &str, roles: &[String], perms: &[String]) -> Result<(String, i64), AuthError> {
        let now = Utc::now();
        let claims = AccessClaims {
            sub: user_id,
            email: email.to_owned(),
            roles: roles.to_vec(),
            perms: perms.to_vec(),
            exp: (now + Duration::minutes(self.access_ttl_minutes)).timestamp() as usize,
            iat: now.timestamp() as usize,
            iss: TOKEN_ISSUER.into(),
            aud: TOKEN_AUDIENCE.into(),
            typ: "access".into(),
        };
        let token = encode(
            &Header::new(Algorithm::HS256),
            &claims,
            &EncodingKey::from_secret(self.secret.as_bytes()),
        )
        .map_err(|_| AuthError::Internal)?;
        Ok((token, self.access_ttl_minutes * 60))
    }
    fn new_refresh_token(&self) -> String {
        format!("{}.{}", Uuid::new_v4(), Uuid::new_v4())
    }
    fn hash_refresh_token(&self, raw: &str) -> String {
        hex::encode(Sha256::digest(raw.as_bytes()))
    }
    fn refresh_expiry(&self) -> chrono::DateTime<Utc> {
        Utc::now() + Duration::days(self.refresh_ttl_days)
    }
    fn verify_access_token(&self, token: &str) -> Result<AccessClaims, AuthError> {
        let mut validation = Validation::new(Algorithm::HS256);
        validation.set_issuer(&[TOKEN_ISSUER]);
        validation.set_audience(&[TOKEN_AUDIENCE]);
        validation.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
        validation.leeway = 30;
        decode::<AccessClaims>(
            token,
            &DecodingKey::from_secret(self.secret.as_bytes()),
            &validation,
        )
        .map(|data| data.claims)
        .ok()
        .filter(|claims| claims.typ == "access")
        .ok_or(AuthError::InvalidAccessToken)
    }
    fn new_otp(&self) -> String {
        use rand::Rng;
        format!("{:06}", OsRng.gen_range(0..1_000_000u32))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn passwords_are_hashed_and_verified() {
        let hasher = Argon2PasswordHasher;
        let hash = hasher.hash("correct-horse").unwrap();
        assert_ne!(hash, "correct-horse");
        assert!(hasher.verify("correct-horse", &hash).unwrap());
        assert!(!hasher.verify("wrong-password", &hash).unwrap());
    }

    #[test]
    fn refresh_tokens_are_random_and_only_hashes_are_stable() {
        let tokens = JwtTokenService::new("a-secret-that-is-at-least-32-bytes-long".into(), 15, 14);
        let first = tokens.new_refresh_token();
        let second = tokens.new_refresh_token();
        assert_ne!(first, second);
        assert_ne!(tokens.hash_refresh_token(&first), first);
        assert_eq!(
            tokens.hash_refresh_token(&first),
            tokens.hash_refresh_token(&first)
        );
    }

    #[test]
    fn access_token_round_trips_and_rejects_tampering() {
        let tokens = JwtTokenService::new("a-secret-that-is-at-least-32-bytes-long".into(), 15, 14);
        let user_id = Uuid::new_v4();
        let roles = vec!["customer".to_owned(), "manager".to_owned()];
        let (jwt, ttl) = tokens.issue(user_id, "person@example.com", &roles, &["event.manage".to_owned()]).unwrap();
        assert_eq!(ttl, 900);
        let claims = tokens.verify_access_token(&jwt).unwrap();
        assert_eq!(claims.sub, user_id);
        assert_eq!(claims.roles, roles);
        assert_eq!(claims.perms, vec!["event.manage".to_owned()]);
        assert!(tokens.verify_access_token(&(jwt + "x")).is_err());
    }

    #[test]
    fn otp_codes_are_six_digits() {
        let tokens = JwtTokenService::new("a-secret-that-is-at-least-32-bytes-long".into(), 15, 14);
        for _ in 0..50 {
            let otp = tokens.new_otp();
            assert_eq!(otp.len(), 6);
            assert!(otp.chars().all(|c| c.is_ascii_digit()));
        }
    }

    #[test]
    fn rejects_tokens_signed_with_another_secret_or_audience() {
        let tokens = JwtTokenService::new("a-secret-that-is-at-least-32-bytes-long".into(), 15, 14);
        let attacker = JwtTokenService::new("another-secret-that-is-32-bytes-long!!".into(), 15, 14);
        let (forged, _) = attacker.issue(Uuid::new_v4(), "evil@example.com", &["admin".to_owned()], &[]).unwrap();
        assert!(tokens.verify_access_token(&forged).is_err());

        let now = Utc::now().timestamp() as usize;
        let wrong_audience = AccessClaims { sub: Uuid::new_v4(), email: "a@b.co".into(), roles: vec![], perms: vec![], exp: now + 600, iat: now, iss: TOKEN_ISSUER.into(), aud: "other-api".into(), typ: "access".into() };
        let token = encode(&Header::new(Algorithm::HS256), &wrong_audience, &EncodingKey::from_secret(b"a-secret-that-is-at-least-32-bytes-long")).unwrap();
        assert!(tokens.verify_access_token(&token).is_err());

        let wrong_type = AccessClaims { aud: TOKEN_AUDIENCE.into(), typ: "refresh".into(), ..wrong_audience };
        let token = encode(&Header::new(Algorithm::HS256), &wrong_type, &EncodingKey::from_secret(b"a-secret-that-is-at-least-32-bytes-long")).unwrap();
        assert!(tokens.verify_access_token(&token).is_err());
    }

    #[test]
    fn rejects_unsigned_none_algorithm_tokens() {
        let tokens = JwtTokenService::new("a-secret-that-is-at-least-32-bytes-long".into(), 15, 14);
        // header {"alg":"none","typ":"JWT"} – không chữ ký
        let unsigned = "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwMDAifQ.";
        assert!(tokens.verify_access_token(unsigned).is_err());
    }
}
