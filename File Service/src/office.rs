//! Nhận dạng docx / xlsx từ gói ZIP (OOXML) và TỪ CHỐI tệp có macro (.docm / .xlsm đổi đuôi).
//! Đọc mục lục ZIP (central directory), giải nén `[Content_Types].xml` (giới hạn 1 MB) để kiểm main content type;
//! có `vbaProject.bin` hoặc content type `macroEnabled` ⇒ không nhận.

use miniz_oxide::inflate::decompress_to_vec_with_limit;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Office {
    Docx,
    Xlsx,
}

const DOCX_MAIN: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";
const XLSX_MAIN: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml";
const MAX_XML: usize = 1024 * 1024;

fn u16_at(b: &[u8], at: usize) -> Option<usize> {
    b.get(at..at + 2).map(|s| u16::from_le_bytes([s[0], s[1]]) as usize)
}
fn u32_at(b: &[u8], at: usize) -> Option<usize> {
    b.get(at..at + 4).map(|s| u32::from_le_bytes([s[0], s[1], s[2], s[3]]) as usize)
}

struct Entry {
    name: String,
    method: usize,
    compressed: usize,
    local_offset: usize,
}

/// Mục lục ZIP; None khi không phải ZIP hợp lệ
fn entries(b: &[u8]) -> Option<Vec<Entry>> {
    // End of central directory: tìm từ cuối (comment tối đa 65 535 byte)
    let floor = b.len().saturating_sub(22 + 65_535);
    let eocd = (floor..=b.len().checked_sub(22)?).rev().find(|&i| b[i..].starts_with(&[0x50, 0x4B, 0x05, 0x06]))?;
    let count = u16_at(b, eocd + 10)?;
    let mut at = u32_at(b, eocd + 16)?;
    let mut out = Vec::with_capacity(count.min(4096));
    for _ in 0..count.min(4096) {
        if !b.get(at..)?.starts_with(&[0x50, 0x4B, 0x01, 0x02]) {
            return None;
        }
        let (name_len, extra_len, comment_len) = (u16_at(b, at + 28)?, u16_at(b, at + 30)?, u16_at(b, at + 32)?);
        let name = String::from_utf8_lossy(b.get(at + 46..at + 46 + name_len)?).into_owned();
        out.push(Entry { name, method: u16_at(b, at + 10)?, compressed: u32_at(b, at + 20)?, local_offset: u32_at(b, at + 42)? });
        at += 46 + name_len + extra_len + comment_len;
    }
    Some(out)
}

fn content_of(b: &[u8], entry: &Entry) -> Option<Vec<u8>> {
    let at = entry.local_offset;
    if !b.get(at..)?.starts_with(&[0x50, 0x4B, 0x03, 0x04]) {
        return None;
    }
    let start = at + 30 + u16_at(b, at + 26)? + u16_at(b, at + 28)?;
    let raw = b.get(start..start.checked_add(entry.compressed)?)?;
    match entry.method {
        0 if raw.len() <= MAX_XML => Some(raw.to_vec()),
        8 => decompress_to_vec_with_limit(raw, MAX_XML).ok(),
        _ => None,
    }
}

/// docx / xlsx không macro ⇒ Some; mọi trường hợp khác (ZIP thường, có macro, hỏng) ⇒ None
pub fn detect(bytes: &[u8]) -> Option<Office> {
    let list = entries(bytes)?;
    if list.iter().any(|e| e.name.to_ascii_lowercase().contains("vbaproject")) {
        return None;
    }
    let types = list.iter().find(|e| e.name == "[Content_Types].xml")?;
    let xml = String::from_utf8(content_of(bytes, types)?).ok()?;
    if xml.to_ascii_lowercase().contains("macroenabled") {
        return None;
    }
    match (xml.contains(DOCX_MAIN), xml.contains(XLSX_MAIN)) {
        (true, false) => Some(Office::Docx),
        (false, true) => Some(Office::Xlsx),
        _ => None,
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// Dựng ZIP tối thiểu: (tên, nội dung, nén deflate?)
    pub fn zip(files: &[(&str, &[u8], bool)]) -> Vec<u8> {
        let (mut out, mut central) = (Vec::new(), Vec::new());
        for (name, data, deflate) in files {
            let body = if *deflate { miniz_oxide::deflate::compress_to_vec(data, 6) } else { data.to_vec() };
            let method: u16 = if *deflate { 8 } else { 0 };
            let offset = out.len() as u32;
            out.extend_from_slice(&[0x50, 0x4B, 0x03, 0x04, 20, 0, 0, 0]);
            out.extend_from_slice(&method.to_le_bytes());
            out.extend_from_slice(&[0; 8]); // giờ, ngày, crc (không kiểm)
            out.extend_from_slice(&(body.len() as u32).to_le_bytes());
            out.extend_from_slice(&(data.len() as u32).to_le_bytes());
            out.extend_from_slice(&(name.len() as u16).to_le_bytes());
            out.extend_from_slice(&[0, 0]);
            out.extend_from_slice(name.as_bytes());
            out.extend_from_slice(&body);
            central.extend_from_slice(&[0x50, 0x4B, 0x01, 0x02, 20, 0, 20, 0, 0, 0]);
            central.extend_from_slice(&method.to_le_bytes());
            central.extend_from_slice(&[0; 8]);
            central.extend_from_slice(&(body.len() as u32).to_le_bytes());
            central.extend_from_slice(&(data.len() as u32).to_le_bytes());
            central.extend_from_slice(&(name.len() as u16).to_le_bytes());
            central.extend_from_slice(&[0; 12]); // extra, comment, disk, attrs nội (2) + ngoài (4)
            central.extend_from_slice(&offset.to_le_bytes());
            central.extend_from_slice(name.as_bytes());
        }
        let (cd_offset, cd_len) = (out.len() as u32, central.len() as u32);
        out.extend_from_slice(&central);
        out.extend_from_slice(&[0x50, 0x4B, 0x05, 0x06, 0, 0, 0, 0]);
        out.extend_from_slice(&(files.len() as u16).to_le_bytes());
        out.extend_from_slice(&(files.len() as u16).to_le_bytes());
        out.extend_from_slice(&cd_len.to_le_bytes());
        out.extend_from_slice(&cd_offset.to_le_bytes());
        out.extend_from_slice(&[0, 0]);
        out
    }

    pub fn types(main: &str) -> Vec<u8> {
        format!(r#"<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/main.xml" ContentType="{main}"/></Types>"#).into_bytes()
    }

    pub fn docx() -> Vec<u8> {
        zip(&[("[Content_Types].xml", &types(DOCX_MAIN), true), ("word/document.xml", b"<w:document/>", true)])
    }
    pub fn xlsx() -> Vec<u8> {
        zip(&[("[Content_Types].xml", &types(XLSX_MAIN), false), ("xl/workbook.xml", b"<workbook/>", false)])
    }

    #[test]
    fn accepts_plain_docx_and_xlsx_compressed_or_stored() {
        assert_eq!(detect(&docx()), Some(Office::Docx));
        assert_eq!(detect(&xlsx()), Some(Office::Xlsx));
    }

    #[test]
    fn rejects_macro_enabled_and_fake_office_files() {
        // .docm đổi đuôi: content type macroEnabled + vbaProject.bin
        let docm = zip(&[("[Content_Types].xml", &types("application/vnd.ms-word.document.macroEnabled.main+xml"), true), ("word/document.xml", b"x", true), ("word/vbaProject.bin", b"VBA", false)]);
        assert_eq!(detect(&docm), None);
        // Chỉ có vbaProject.bin (content type đã bị sửa cho giống docx)
        let sneaky = zip(&[("[Content_Types].xml", &types(DOCX_MAIN), true), ("word/vbaProject.bin", b"VBA", false)]);
        assert_eq!(detect(&sneaky), None);
        let xlsm = zip(&[("[Content_Types].xml", &types("application/vnd.ms-excel.sheet.macroEnabled.main+xml"), true)]);
        assert_eq!(detect(&xlsm), None);
        // ZIP thường có tên mục giả "word/document" nhưng không có [Content_Types].xml
        assert_eq!(detect(&zip(&[("word/document.xml", b"x", false)])), None);
        // Hỏng / không phải ZIP / cắt cụt
        assert_eq!(detect(b"PK\x03\x04garbage"), None);
        assert_eq!(detect(&docx()[..40]), None);
        assert_eq!(detect(b""), None);
    }
}
