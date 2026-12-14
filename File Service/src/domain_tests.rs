use super::*;
use chrono::TimeZone;

fn pdf(len: usize) -> Vec<u8> {
    let mut bytes = b"%PDF-1.7\n".to_vec();
    bytes.resize(len, b'x');
    bytes
}

#[test]
fn name_whitelist_and_path_tricks() {
    assert_eq!(validate_name("  Biên bản.PDF ").unwrap().1.mime, "application/pdf");
    assert_eq!(validate_name("anh.jpeg").unwrap().1.mime, "image/jpeg");
    assert_eq!(validate_name("bang-tinh.xlsx").unwrap().1.kind, FileKind::Excel);
    for bad in ["../../x.pdf", "..\\x.pdf", "a/b.pdf", "C:x.pdf", "a..pdf", ".pdf", "", "x\u{0}.pdf"] {
        assert!(matches!(validate_name(bad), Err(FileError::Validation(_))), "{bad}");
    }
    for unsupported in ["virus.exe", "script.js", "khong-duoi", "trang.html", "nen.zip"] {
        assert_eq!(validate_name(unsupported), Err(FileError::UnsupportedType), "{unsupported}");
    }
    assert!(validate_name(&format!("{}.pdf", "a".repeat(252))).is_err());
}

#[test]
fn size_limits() {
    assert!(matches!(validate_size(0, HARD_MAX_BYTES), Err(FileError::Validation(_))));
    assert_eq!(validate_size(HARD_MAX_BYTES as i64 + 1, HARD_MAX_BYTES), Err(FileError::TooLarge));
    // Cấu hình không được nâng trần quá 20 MB
    assert_eq!(validate_size(HARD_MAX_BYTES as i64 + 1, 100 * 1024 * 1024), Err(FileError::TooLarge));
    assert_eq!(validate_size(1024, 1000), Err(FileError::TooLarge));
    assert_eq!(validate_size(HARD_MAX_BYTES as i64, HARD_MAX_BYTES), Ok(HARD_MAX_BYTES));
}

#[test]
fn sniffs_content_not_extension() {
    assert_eq!(sniff(&[0xFF, 0xD8, 0xFF, 0xE0, 0, 0]).unwrap().mime, "image/jpeg");
    assert_eq!(sniff(b"\x89PNG\r\n\x1a\n....").unwrap().mime, "image/png");
    assert_eq!(sniff(b"RIFF\x10\0\0\0WEBPVP8 ").unwrap().mime, "image/webp");
    assert_eq!(sniff(&pdf(32)).unwrap().kind, FileKind::Pdf);
    assert_eq!(sniff(&crate::office::tests::docx()).unwrap().mime, DOCX_MIME);
    assert_eq!(sniff(&crate::office::tests::xlsx()).unwrap().mime, XLSX_MIME);
    // Chỉ có tên mục giả (không có [Content_Types].xml), ZIP thường, tệp thực thi Windows, HTML đều bị từ chối
    assert!(sniff(b"PK\x03\x04....[Content_Types].xml....word/document.xml").is_none());
    assert!(sniff(b"PK\x03\x04....readme.txt").is_none());
    assert!(sniff(b"MZ\x90\0\x03\0\0\0").is_none());
    assert!(sniff(b"<html><script>").is_none());
    assert!(sniff(b"").is_none());
}

#[test]
fn verify_rejects_renamed_and_resized_files() {
    let exe = b"MZ\x90\0this program cannot be run in DOS mode".to_vec();
    assert_eq!(verify_content("application/pdf", exe.len() as u64, &exe), Err("Nội dung tệp không thuộc loại được phép"));
    let png = b"\x89PNG\r\n\x1a\nIHDR".to_vec();
    assert_eq!(verify_content("application/pdf", png.len() as u64, &png), Err("Nội dung tệp không khớp với đuôi tệp"));
    let body = pdf(100);
    assert_eq!(verify_content("application/pdf", 99, &body), Err("Kích thước tệp không khớp với khai báo"));
    let ok = verify_content("application/pdf", 100, &body).unwrap();
    assert_eq!(ok.kind, FileKind::Pdf);
    assert_eq!(ok.sha256.len(), 64);
    assert_eq!(verify_content("application/pdf", 3, b"%PD"), Err("Nội dung tệp không thuộc loại được phép"));
}

#[test]
fn sha256_matches_known_value() {
    let checked = verify_content("application/pdf", 5, b"%PDF-").unwrap();
    assert_eq!(checked.sha256, hex::encode(sha2::Sha256::digest(b"%PDF-")));
    assert_eq!(hex::encode(sha2::Sha256::digest(b"abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
}

#[test]
fn storage_keys_never_contain_user_input() {
    let id = Uuid::parse_str("7c9e6679-7425-40de-944b-e07fc1f90ae7").unwrap();
    let at = Utc.with_ymd_and_hms(2026, 3, 9, 10, 0, 0).unwrap();
    assert_eq!(storage_key("dev", at, id, "pdf"), "dev/2026/03/7c9e6679-7425-40de-944b-e07fc1f90ae7.pdf");
    assert_eq!(incoming_key("dev", id), "incoming/dev/7c9e6679-7425-40de-944b-e07fc1f90ae7");
}

#[test]
fn entity_and_document_types() {
    assert_eq!(EntityType::parse("event_cost"), Some(EntityType::EventCost));
    assert_eq!(EntityType::parse("task_comment"), Some(EntityType::TaskComment));
    assert_eq!(EntityType::parse("events"), None);
    assert_eq!(validate_document_type(Some("receipt")), Ok(Some("receipt".into())));
    assert_eq!(validate_document_type(Some(" ")), Ok(None));
    assert!(validate_document_type(Some("hack")).is_err());
    assert!(validate_title(Some(&"t".repeat(201))).is_err());
    assert_eq!(validate_title(Some(" Hóa đơn ")), Ok(Some("Hóa đơn".into())));
}

#[test]
fn download_is_always_an_attachment() {
    let header = attachment_disposition("Hóa đơn \"T3\".pdf");
    assert!(header.starts_with("attachment; filename=\"H_a __n _T3_.pdf\"; filename*=UTF-8''"), "{header}");
    assert!(header.ends_with("H%C3%B3a%20%C4%91%C6%A1n%20%22T3%22.pdf"), "{header}");
}
