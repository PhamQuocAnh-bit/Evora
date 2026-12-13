    #[tokio::test]
    async fn directory_lists_staff_and_hides_contacts_from_customers() {
        let (service, _, admin, customer) = fixture();
        let staff_view = service.directory(&admin, Default::default()).await.unwrap();
        assert_eq!(staff_view.len(), 1, "customers are not part of the staff directory");
        assert_eq!(staff_view[0].email.as_deref(), Some("admin@example.com"));
        let customer_view = service.directory(&customer, Default::default()).await.unwrap();
        assert!(customer_view.iter().all(|entry| entry.email.is_none() && entry.phone.is_none()));
    }

    /// T-005: nhiều khách hàng (> 100) không đẩy nhân sự ra khỏi danh bạ; lọc theo chức danh, tên, trạng thái
    #[tokio::test]
    async fn directory_keeps_staff_among_many_customers_and_filters_by_role() {
        use crate::users::domain::DirectoryFilter;
        let (service, repo, admin, _) = fixture();
        let manager = Uuid::new_v4();
        repo.insert_user(manager, "qlsk@example.com", vec!["event_manager"]);
        repo.users.lock().unwrap().get_mut(&manager).unwrap().full_name = "Đỗ Thanh Hương".into();
        let locked = Uuid::new_v4();
        repo.insert_user(locked, "locked@example.com", vec!["event_staff"]);
        repo.users.lock().unwrap().get_mut(&locked).unwrap().status = UserStatus::Locked;
        for index in 0..150 {
            repo.insert_user(Uuid::new_v4(), &format!("khach{index}@evora.test"), vec!["customer"]);
        }
        let all = service.directory(&admin, Default::default()).await.unwrap();
        assert!(all.iter().any(|entry| entry.id == manager), "QLSK cũ vẫn có trong danh bạ dù có 150 khách mới hơn");
        assert!(all.iter().all(|entry| entry.id != locked), "danh bạ người dùng chỉ gồm tài khoản đang hoạt động");
        let managers = service.directory(&admin, DirectoryFilter { role: Some("event_manager".into()), ..Default::default() }).await.unwrap();
        assert_eq!(managers.iter().map(|entry| entry.id).collect::<Vec<_>>(), vec![manager]);
        let by_name = service.directory(&admin, DirectoryFilter { q: Some("hương".into()), ..Default::default() }).await.unwrap();
        assert_eq!(by_name.len(), 1);
        assert!(service.directory(&admin, DirectoryFilter { role: Some("x'; drop".into()), ..Default::default() }).await.is_err(), "mã chức danh không hợp lệ");
        // API nội bộ: cùng lọc nhân sự, gồm cả tài khoản bị khóa với active=false
        let internal = service.internal_directory(DirectoryFilter { role: Some("event_staff".into()), ..Default::default() }).await.unwrap();
        assert!(internal.iter().any(|entry| entry.id == locked && !entry.active));
    }

    fn signed(claims: serde_json::Value) -> String {
        jsonwebtoken::encode(
            &jsonwebtoken::Header::new(Algorithm::HS256),
            &claims,
            &jsonwebtoken::EncodingKey::from_secret(b"01234567890123456789012345678901"),
        )
        .unwrap()
    }

    #[tokio::test]
    async fn authenticate_requires_audience_and_access_token_type() {
        let (service, _, admin, _) = fixture();
        let exp = (Utc::now().timestamp() + 600) as usize;
        let base = serde_json::json!({ "sub": admin.user_id, "email": "admin@example.com", "exp": exp, "iat": 0, "iss": TOKEN_ISSUER });
        let mut no_audience = base.clone();
        no_audience["typ"] = "access".into();
        assert_eq!(service.authenticate(&signed(no_audience)).await.unwrap_err(), UserError::Unauthorized);

        let mut wrong_type = base.clone();
        wrong_type["aud"] = TOKEN_AUDIENCE.into();
        wrong_type["typ"] = "refresh".into();
        assert_eq!(service.authenticate(&signed(wrong_type)).await.unwrap_err(), UserError::Unauthorized);

        let mut valid = base;
        valid["aud"] = TOKEN_AUDIENCE.into();
        valid["typ"] = "access".into();
        assert_eq!(service.authenticate(&signed(valid)).await.unwrap().user_id, admin.user_id);
    }

    #[tokio::test]
    async fn internal_key_comparison_rejects_prefixes() {
        let (service, _, _, _) = fixture();
        assert!(service.authorize_internal("internal-test-key-012345678901").is_ok());
        assert!(service.authorize_internal("internal-test-key-01234567890").is_err());
        assert!(service.authorize_internal("").is_err());
    }

    #[tokio::test]
    async fn non_admin_cannot_create_users_or_change_roles() {
        let (service, _, _, user) = fixture();
        let input = CreateUser {
            full_name: "New Person".into(),
            username: None,
            email: "new@example.com".into(),
            phone: None,
            password: None,
        };
        assert_eq!(
            service.create_user(&user, input).await.unwrap_err(),
            UserError::Forbidden
        );
        assert_eq!(
            service
                .assign_role(&user, user.user_id, "admin")
                .await
                .unwrap_err(),
            UserError::Forbidden
        );
    }

    #[tokio::test]
    async fn role_manager_without_admin_role_cannot_grant_admin() {
        let (service, _, _, mut role_manager) = fixture();
        role_manager.roles = vec!["role_manager".into()];
        role_manager.authorities = vec!["role_manage".into()];
        assert_eq!(
            service
                .assign_role(&role_manager, role_manager.user_id, "admin")
                .await
                .unwrap_err(),
            UserError::Forbidden
        );
    }

    #[tokio::test]
    async fn profile_access_is_limited_to_self_or_admin() {
        let (service, repo, admin, user) = fixture();
        assert!(service.get_user(&user, user.user_id).await.is_ok());
        assert_eq!(
            service.get_user(&user, admin.user_id).await.unwrap_err(),
            UserError::Forbidden
        );
        assert!(service.get_user(&admin, user.user_id).await.is_ok());
        let changed = service
            .update_profile(
                &user,
                user.user_id,
                UpdateProfile {
                    full_name: Some("Updated Name".into()),
                    username: None,
                    phone: None,
                },
            )
            .await
            .unwrap();
        assert_eq!(changed.full_name, "Updated Name");
        assert_eq!(
            repo.get_user(user.user_id)
                .await
                .unwrap()
                .unwrap()
                .full_name,
            "Updated Name"
        );
    }

    #[tokio::test]
    async fn admin_created_user_gets_login_account_and_normalized_profile() {
        let (service, repo, admin, _) = fixture();
        let input = || CreateUser {
            full_name: "  Nguyen An  ".into(),
            username: Some(" An.Nguyen ".into()),
            email: " An.Nguyen@Example.com ".into(),
            phone: Some(" 0901 234 567 ".into()),
            password: Some("initial-pass-123".into()),
        };

        let created = service.create_user(&admin, input()).await.unwrap();
        assert_eq!(created.full_name, "Nguyen An");
        assert_eq!(created.email, "an.nguyen@example.com");
        assert_eq!(created.username.as_deref(), Some("an.nguyen"));
        assert_eq!(created.phone.as_deref(), Some("0901 234 567"));
        let hash = repo.password_hashes.lock().unwrap().get(&created.id).cloned().unwrap();
        assert!(hash.starts_with("$argon2"), "login account stores an Argon2 hash, never the password");
        assert_eq!(
            service.create_user(&admin, input()).await.unwrap_err(),
            UserError::DuplicateEmail
        );
    }

    #[tokio::test]
    async fn admin_created_user_without_password_gets_unusable_random_password() {
        let (service, repo, admin, _) = fixture();
        let input = CreateUser { full_name: "Staff One".into(), username: None, email: "staff@example.com".into(), phone: None, password: None };
        let created = service.create_user(&admin, input).await.unwrap();
        assert!(repo.password_hashes.lock().unwrap().contains_key(&created.id));
        let weak = CreateUser { full_name: "Staff Two".into(), username: None, email: "two@example.com".into(), phone: None, password: Some("short".into()) };
        assert!(matches!(service.create_user(&admin, weak).await, Err(UserError::Validation(_))));
    }

    #[tokio::test]
    async fn internal_status_and_directory_expose_current_roles() {
        let (service, _, admin, customer) = fixture();
        let status = service.account_status(admin.user_id).await.unwrap();
        assert_eq!(status.roles, vec!["admin".to_owned()]);
        assert_eq!(service.account_status(Uuid::new_v4()).await.unwrap_err(), UserError::NotFound);
        let directory = service.internal_directory(Default::default()).await.unwrap();
        assert!(directory.iter().all(|entry| entry.id != customer.user_id), "customers are not staff");
    }
    #[tokio::test]
    async fn administrator_cannot_deactivate_self() {
        let (service, _, admin, _) = fixture();
        assert_eq!(
            service
                .set_status(&admin, admin.user_id, UserStatus::Locked)
                .await
                .unwrap_err(),
            UserError::Conflict
        );
        assert_eq!(
            service
                .delete_user(&admin, admin.user_id)
                .await
                .unwrap_err(),
            UserError::Conflict
        );
    }

    #[test]
    fn internal_provisioning_requires_shared_service_key() {
        let (service, _, _, _) = fixture();
        assert!(
            service
                .authorize_internal("internal-test-key-012345678901")
                .is_ok()
        );
        assert_eq!(
            service.authorize_internal("wrong-key").unwrap_err(),
            UserError::Unauthorized
        );
    }

    #[tokio::test]
    async fn protected_http_routes_reject_missing_bearer_token() {
        let (service, _, _, _) = fixture();
        let response = crate::users::adapters::http::router(Arc::new(service))
            .oneshot(
                axum::http::Request::builder()
                    .uri("/users")
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), axum::http::StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn internal_routes_reject_missing_service_key() {
        let (service, _, admin, _) = fixture();
        let app = crate::users::adapters::http::router(Arc::new(service));
        let request = |uri: String| axum::http::Request::builder().uri(uri).body(axum::body::Body::empty()).unwrap();
        let response = app.clone().oneshot(request(format!("/internal/users/{}/status", admin.user_id))).await.unwrap();
        assert_eq!(response.status(), axum::http::StatusCode::UNAUTHORIZED);
        let response = app.oneshot(request("/internal/directory".into())).await.unwrap();
        assert_eq!(response.status(), axum::http::StatusCode::UNAUTHORIZED);
    }