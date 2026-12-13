use super::*;

impl UserUseCases {
    pub async fn remove_authority(
        &self,
        principal: &Principal,
        role_code: &str,
        authority_code: &str,
    ) -> Result<(), UserError> {
        principal.ensure_authority("role_manage")?;
        let (role_code, authority_code) = (normalize_code(role_code)?, normalize_code(authority_code)?);
        // Không cho tự khóa mình ra ngoài: chức danh admin luôn giữ quyền quản lý người dùng và phân quyền
        if role_code == "admin" && matches!(authority_code.as_str(), "user_manage" | "role_manage") {
            return Err(UserError::Conflict);
        }
        self.repository.remove_authority(&role_code, &authority_code).await?;
        self.audit(principal, "role.permission_revoked", None, Some(role_code), Some(authority_code)).await;
        Ok(())
    }
    pub async fn delete_role(&self, principal: &Principal, code: &str) -> Result<(), UserError> {
        principal.ensure_authority("role_manage")?;
        let code = normalize_code(code)?;
        self.repository.delete_role(&code).await?;
        self.audit(principal, "role.deleted", None, Some(code), None).await;
        Ok(())
    }

    pub async fn create_role(
        &self,
        principal: &Principal,
        input: CreateRole,
    ) -> Result<Role, UserError> {
        principal.ensure_authority("role_manage")?;
        let name = validate_person_name(&input.name, "name")?;
        let code = normalize_code(&input.code)?;
        let role = self
            .repository
            .create_role(CreateRole {
                name,
                code,
                description: clean_optional(input.description),
            })
            .await?;
        self.audit(principal, "role.created", None, Some(role.code.clone()), Some(role.name.clone())).await;
        Ok(role)
    }

    pub async fn create_authority(
        &self,
        principal: &Principal,
        input: CreateAuthority,
    ) -> Result<Authority, UserError> {
        principal.ensure_authority("role_manage")?;
        let name = validate_person_name(&input.name, "name")?;
        let code = normalize_code(&input.code)?;
        self.repository
            .create_authority(CreateAuthority {
                name,
                code,
                description: clean_optional(input.description),
                parent_id: input.parent_id,
            })
            .await
    }

    pub async fn list_authorities(&self, principal: &Principal) -> Result<Vec<Authority>, UserError> {
        principal.ensure_authority("role_manage")?;
        self.repository.list_authorities().await
    }

    pub async fn list_roles(&self, principal: &Principal) -> Result<Vec<Role>, UserError> {
        principal.ensure_active()?;
        self.repository.list_roles().await
    }

    pub async fn remove_role(
        &self,
        principal: &Principal,
        user_id: Uuid,
        role_code: &str,
    ) -> Result<(), UserError> {
        principal.ensure_authority("role_manage")?;
        let role_code = normalize_code(role_code)?;
        if role_code == "admin" && !principal.roles.iter().any(|role| role == "admin") {
            return Err(UserError::Forbidden);
        }
        self.repository.remove_role(user_id, &role_code).await?;
        self.audit(principal, "user.role_removed", Some(user_id), None, Some(role_code)).await;
        Ok(())
    }

    pub async fn assign_role(
        &self,
        principal: &Principal,
        user_id: Uuid,
        role_code: &str,
    ) -> Result<(), UserError> {
        principal.ensure_authority("role_manage")?;
        let role_code = normalize_code(role_code)?;
        if role_code == "admin" && !principal.roles.iter().any(|role| role == "admin") {
            return Err(UserError::Forbidden);
        }
        self.repository.assign_role(user_id, &role_code, Some(principal.user_id)).await?;
        self.audit(principal, "user.role_assigned", Some(user_id), None, Some(role_code)).await;
        Ok(())
    }

    pub async fn assign_authority(
        &self,
        principal: &Principal,
        role_code: &str,
        authority_code: &str,
    ) -> Result<(), UserError> {
        principal.ensure_authority("role_manage")?;
        let (role_code, authority_code) = (normalize_code(role_code)?, normalize_code(authority_code)?);
        self.repository.assign_authority(&role_code, &authority_code).await?;
        self.audit(principal, "role.permission_granted", None, Some(role_code), Some(authority_code)).await;
        Ok(())
    }
}
