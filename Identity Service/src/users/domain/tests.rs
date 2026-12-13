use super::*;

#[test]
fn normalizes_email_and_role_code() {
    assert_eq!(
        normalize_email(" Jane.Doe@Example.com ").unwrap(),
        "jane.doe@example.com"
    );
    assert_eq!(normalize_code(" Event Manager ").unwrap(), "event_manager");
    assert_eq!(
        normalize_username(Some(" Jane.Doe ".into())).unwrap(),
        Some("jane.doe".into())
    );
    assert!(normalize_username(Some("bad username".into())).is_err());
}

#[test]
fn staff_fields_follow_vietnamese_formats() {
    assert_eq!(validate_vn_phone("0901 234 567").unwrap(), "0901234567");
    assert_eq!(validate_vn_phone("+84 901234567").unwrap(), "0901234567");
    assert!(validate_vn_phone("12345").is_err());
    assert!(validate_vn_phone("1901234567").is_err());
    assert_eq!(validate_id_number("001 203 004 005").unwrap(), "001203004005");
    assert!(validate_id_number("123456789").is_ok(), "CMND 9 số");
    assert!(validate_id_number("12345678901").is_err(), "11 số không hợp lệ");
    assert!(validate_id_number("12345678A").is_err());
    let today = NaiveDate::from_ymd_opt(2026, 11, 1).unwrap();
    assert!(validate_birth_date(NaiveDate::from_ymd_opt(2008, 11, 1).unwrap(), today).is_ok(), "vừa đủ 18 tuổi");
    assert!(validate_birth_date(NaiveDate::from_ymd_opt(2008, 11, 2).unwrap(), today).is_err(), "thiếu 1 ngày");
    assert!(validate_birth_date(NaiveDate::from_ymd_opt(2030, 1, 1).unwrap(), today).is_err(), "ngày tương lai");
}

#[test]
fn rejects_invalid_email_empty_name_and_malformed_phone() {
    assert!(normalize_email("missing-at-sign").is_err());
    assert!(validate_person_name("  ", "full name").is_err());
    assert!(validate_phone(Some("phone!?".into())).is_err());
}

#[test]
fn authority_check_requires_active_principal() {
    let mut principal = Principal {
        user_id: Uuid::new_v4(),
        email: "root@example.com".into(),
        roles: vec!["admin".into()],
        authorities: vec![
            "user_manage".into(),
            "role_manage".into(),
            "customer_manage".into(),
            "staff_manage".into(),
        ],
        status: UserStatus::Active,
    };
    assert!(principal.ensure_authority("user_manage").is_ok());
    assert_eq!(
        principal.ensure_authority("missing_permission"),
        Err(UserError::Forbidden)
    );
    principal.status = UserStatus::Locked;
    assert_eq!(
        principal.ensure_authority("user_manage"),
        Err(UserError::Forbidden)
    );
}

#[test]
fn customer_profile_is_validated() {
    let input = |customer_type: &str, company: Option<&str>, phone: &str| CustomerInput {
        full_name: " Trần An ".into(),
        phone: phone.into(),
        customer_type: customer_type.into(),
        company_name: company.map(Into::into),
        address: Some("  ".into()),
        note: None,
    };
    let saved = input("company", Some("Công ty A"), "0912 345 678").validated().unwrap();
    assert_eq!((saved.full_name.as_str(), saved.phone.as_str()), ("Trần An", "0912345678"));
    assert!(saved.address.is_none());
    assert!(input("company", Some(" "), "0912345678").validated().is_err());
    assert!(input("individual", None, "123").validated().is_err());
    assert!(input("other", None, "0912345678").validated().is_err());
}
