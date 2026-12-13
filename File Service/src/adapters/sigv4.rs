//! Ký AWS Signature Version 4 cho URL ký sẵn (presigned URL) của S3 / MinIO / R2.
//! Tự cài đặt thay vì dùng aws-sdk để build nhẹ trên máy ít RAM; kiểm bằng vector chuẩn trong tài liệu AWS.

use chrono::{DateTime, Utc};
use hmac::{Hmac, Mac};
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use sha2::{Digest, Sha256};

/// Mã hóa URI theo SigV4: giữ nguyên A-Z a-z 0-9 - _ . ~, còn lại %XX
pub const STRICT: &AsciiSet = &NON_ALPHANUMERIC.remove(b'-').remove(b'_').remove(b'.').remove(b'~');
/// Như STRICT nhưng giữ '/' (dùng cho đường dẫn object)
pub const PATH: &AsciiSet = &STRICT.remove(b'/');

pub struct Credentials {
    pub access_key: String,
    pub secret_key: String,
    pub region: String,
}

/// Một yêu cầu cần ký sẵn
pub struct Presign<'a> {
    pub method: &'a str,
    /// `host[:port]` đúng như trình duyệt / client sẽ gửi
    pub host: &'a str,
    /// Đường dẫn chưa mã hóa, bắt đầu bằng '/'
    pub path: &'a str,
    /// Tham số thêm (chưa mã hóa), vd. response-content-disposition
    pub query: Vec<(String, String)>,
    /// Header bắt buộc client gửi đúng giá trị (ngoài host), tên viết thường
    pub headers: Vec<(String, String)>,
    pub expires_secs: u64,
    pub at: DateTime<Utc>,
}

fn hmac(key: &[u8], data: &str) -> Vec<u8> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key).expect("HMAC nhận khóa mọi độ dài");
    mac.update(data.as_bytes());
    mac.finalize().into_bytes().to_vec()
}

fn encode(value: &str) -> String {
    utf8_percent_encode(value, STRICT).to_string()
}

/// Trả về phần query đã ký (không có '?'): ghép vào `scheme://host{path}?{query}`
pub fn presign_query(credentials: &Credentials, request: &Presign) -> String {
    let date = request.at.format("%Y%m%d").to_string();
    let amz_date = request.at.format("%Y%m%dT%H%M%SZ").to_string();
    let scope = format!("{date}/{}/s3/aws4_request", credentials.region);

    let mut headers: Vec<(String, String)> = request.headers.iter().map(|(k, v)| (k.to_ascii_lowercase(), v.trim().to_owned())).collect();
    headers.push(("host".into(), request.host.to_owned()));
    headers.sort();
    let signed_headers = headers.iter().map(|(k, _)| k.as_str()).collect::<Vec<_>>().join(";");
    let canonical_headers: String = headers.iter().map(|(k, v)| format!("{k}:{v}\n")).collect();

    let mut query: Vec<(String, String)> = request.query.clone();
    query.extend([
        ("X-Amz-Algorithm".into(), "AWS4-HMAC-SHA256".into()),
        ("X-Amz-Credential".into(), format!("{}/{scope}", credentials.access_key)),
        ("X-Amz-Date".into(), amz_date.clone()),
        ("X-Amz-Expires".into(), request.expires_secs.to_string()),
        ("X-Amz-SignedHeaders".into(), signed_headers.clone()),
    ]);
    let mut encoded: Vec<(String, String)> = query.iter().map(|(k, v)| (encode(k), encode(v))).collect();
    encoded.sort();
    let canonical_query = encoded.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join("&");

    let canonical_request = format!(
        "{}\n{}\n{canonical_query}\n{canonical_headers}\n{signed_headers}\nUNSIGNED-PAYLOAD",
        request.method,
        utf8_percent_encode(request.path, PATH)
    );
    let string_to_sign = format!("AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}", hex::encode(Sha256::digest(canonical_request.as_bytes())));

    let key = hmac(format!("AWS4{}", credentials.secret_key).as_bytes(), &date);
    let key = hmac(&key, &credentials.region);
    let key = hmac(&key, "s3");
    let key = hmac(&key, "aws4_request");
    let signature = hex::encode(hmac(&key, &string_to_sign));
    format!("{canonical_query}&X-Amz-Signature={signature}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn aws_example() -> Credentials {
        Credentials { access_key: "AKIAIOSFODNN7EXAMPLE".into(), secret_key: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".into(), region: "us-east-1".into() }
    }

    /// Vector chuẩn "Query String Request Authentication" trong tài liệu Amazon S3 (GET examplebucket/test.txt)
    #[test]
    fn matches_aws_documented_presigned_url() {
        let query = presign_query(&aws_example(), &Presign {
            method: "GET",
            host: "examplebucket.s3.amazonaws.com",
            path: "/test.txt",
            query: vec![],
            headers: vec![],
            expires_secs: 86400,
            at: Utc.with_ymd_and_hms(2013, 5, 24, 0, 0, 0).unwrap(),
        });
        assert_eq!(
            query,
            "X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request\
             &X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host\
             &X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"
        );
    }

    #[test]
    fn signed_headers_and_extra_query_change_the_signature() {
        let base = |headers: Vec<(String, String)>, query: Vec<(String, String)>| {
            presign_query(&aws_example(), &Presign {
                method: "PUT",
                host: "127.0.0.1:9000",
                path: "/evora-files/incoming/dev/a b",
                query,
                headers,
                expires_secs: 300,
                at: Utc.with_ymd_and_hms(2026, 11, 6, 0, 0, 0).unwrap(),
            })
        };
        let plain = base(vec![], vec![]);
        let typed = base(vec![("Content-Type".into(), "application/pdf".into()), ("content-length".into(), "10".into())], vec![]);
        assert!(typed.contains("X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost"), "{typed}");
        assert_ne!(plain.rsplit_once('=').unwrap().1, typed.rsplit_once('=').unwrap().1);
        let disposition = base(vec![], vec![("response-content-disposition".into(), "attachment; filename=\"a.pdf\"".into())]);
        assert!(disposition.starts_with("X-Amz-Algorithm"));
        assert!(disposition.contains("response-content-disposition=attachment%3B%20filename%3D%22a.pdf%22"), "{disposition}");
    }
}
