use serde::Deserialize;
use uuid::Uuid;

use crate::{
    adapters::security::JwtAuthenticator,
    domain::{EventError, Principal},
    ports::IdentityProvider,
};

#[derive(Deserialize)]
struct UserResponse {
    id: Uuid,
    email: String,
    status: String,
    roles: Vec<String>,
    authorities: Vec<String>,
}

pub struct HttpUserDirectory {
    client: reqwest::Client,
    base_url: String,
    jwt: JwtAuthenticator,
}
impl HttpUserDirectory {
    pub fn new(base_url: String, jwt: JwtAuthenticator) -> Result<Self, EventError> {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(3))
            .build()
            .map_err(|_| EventError::Internal)?;
        Ok(Self {
            client,
            base_url: base_url.trim_end_matches('/').to_owned(),
            jwt,
        })
    }
}
#[async_trait::async_trait]
impl IdentityProvider for HttpUserDirectory {
    async fn authenticate(&self, token: &str) -> Result<Principal, EventError> {
        let (sub, _) = self.jwt.subject(token)?;
        let response = self
            .client
            .get(format!("{}/users/{}", self.base_url, sub))
            .bearer_auth(token)
            .send()
            .await
            .map_err(|_| EventError::Unauthorized)?;
        if !response.status().is_success() {
            return Err(EventError::Unauthorized);
        }
        let user: UserResponse = response
            .json()
            .await
            .map_err(|_| EventError::Unauthorized)?;
        if user.id != sub || user.status != "active" {
            return Err(EventError::Unauthorized);
        }
        Ok(Principal {
            user_id: user.id,
            email: user.email,
            roles: user.roles,
            authorities: user.authorities,
        })
    }
}
