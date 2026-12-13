use chrono::{DateTime, Datelike, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum UserError {
    #[error("invalid input: {0}")]
    Validation(String),
    #[error("user was not found")]
    NotFound,
    #[error("email already exists")]
    DuplicateEmail,
    #[error("identity card number already exists")]
    DuplicateIdNumber,
    #[error("resource already exists")]
    Conflict,
    #[error("operation is forbidden")]
    Forbidden,
    #[error("authentication is required")]
    Unauthorized,
    #[error("role is still assigned to users")]
    RoleInUse,
    #[error("user service internal error")]
    Internal,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum UserStatus {
    Active,
    Inactive,
    Locked,
}

impl UserStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Inactive => "inactive",
            Self::Locked => "locked",
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Principal {
    pub user_id: Uuid,
    pub email: String,
    pub roles: Vec<String>,
    pub authorities: Vec<String>,
    pub status: UserStatus,
}

impl Principal {
    pub fn ensure_active(&self) -> Result<(), UserError> {
        if self.status == UserStatus::Active {
            Ok(())
        } else {
            Err(UserError::Forbidden)
        }
    }
    pub fn ensure_authority(&self, code: &str) -> Result<(), UserError> {
        self.ensure_active()?;
        if self.authorities.iter().any(|authority| authority == code) {
            Ok(())
        } else {
            Err(UserError::Forbidden)
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct User {
    pub id: Uuid,
    pub full_name: String,
    pub username: Option<String>,
    pub email: String,
    pub phone: Option<String>,
    pub status: UserStatus,
    pub roles: Vec<String>,
    pub authorities: Vec<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// Admin tạo tài khoản nhân sự. Không gửi mật khẩu thì tài khoản nhận mật khẩu ngẫu nhiên
/// không dùng được; người dùng tự đặt mật khẩu bằng chức năng quên mật khẩu (OTP).
#[derive(Clone, Debug, Deserialize)]
pub struct CreateUser {
    pub full_name: String,
    pub username: Option<String>,
    pub email: String,
    pub phone: Option<String>,
    #[serde(default)]
    pub password: Option<String>,
}

/// Trạng thái tài khoản cho lời gọi nội bộ (Event kiểm tra trước thao tác nhạy cảm)
#[derive(Clone, Debug, Serialize)]
pub struct AccountStatus {
    pub id: Uuid,
    pub status: UserStatus,
    pub roles: Vec<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct UpdateProfile {
    pub full_name: Option<String>,
    pub username: Option<String>,
    pub phone: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct StaffProfile {
    pub id: Uuid,
    pub user_id: Uuid,
    pub employee_code: String,
    pub department: Option<String>,
    pub position: Option<String>,
    pub status: String,
    pub joined_at: Option<DateTime<Utc>>,
    pub date_of_birth: Option<NaiveDate>,
    /// Số CMND (9 số) hoặc CCCD (12 số)
    pub id_number: Option<String>,
    pub address: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// Admin tạo tài khoản nhân viên: mọi trường đều bắt buộc. Chức danh quyết định quyền sử dụng hệ thống.
#[derive(Clone, Debug, Deserialize)]
pub struct CreateStaff {
    pub full_name: String,
    pub email: String,
    pub phone: String,
    pub date_of_birth: NaiveDate,
    pub id_number: String,
    pub address: String,
    /// Mã chức danh (vai trò), vd. `cskh`, `event_manager`
    pub role_code: String,
    pub password: String,
}

/// Tài khoản nhân viên vừa tạo: hồ sơ người dùng + hồ sơ nhân viên
#[derive(Clone, Debug, Serialize)]
pub struct StaffAccount {
    pub user: User,
    pub profile: StaffProfile,
}

/// Số điện thoại Việt Nam: 0xxxxxxxxx hoặc +84xxxxxxxxx (bỏ qua dấu cách, chấm, gạch)
pub fn validate_vn_phone(value: &str) -> Result<String, UserError> {
    let phone: String = value.chars().filter(|c| !matches!(c, ' ' | '.' | '-')).collect();
    let local = phone.strip_prefix("+84").map(|rest| format!("0{rest}")).unwrap_or(phone);
    if local.len() == 10 && local.starts_with('0') && local.chars().all(|c| c.is_ascii_digit()) {
        Ok(local)
    } else {
        Err(UserError::Validation("Số điện thoại phải là số Việt Nam gồm 10 chữ số".into()))
    }
}

/// CMND 9 số hoặc CCCD 12 số
pub fn validate_id_number(value: &str) -> Result<String, UserError> {
    let id: String = value.chars().filter(|c| !c.is_whitespace()).collect();
    if (id.len() == 9 || id.len() == 12) && id.chars().all(|c| c.is_ascii_digit()) {
        Ok(id)
    } else {
        Err(UserError::Validation("Số giấy tờ phải gồm 9 (CMND) hoặc 12 (CCCD) chữ số".into()))
    }
}

/// Nhân viên phải đủ 18 tuổi và không quá 100 tuổi
pub fn validate_birth_date(date: NaiveDate, today: NaiveDate) -> Result<NaiveDate, UserError> {
    let mut age = today.year() - date.year();
    if (today.month(), today.day()) < (date.month(), date.day()) {
        age -= 1;
    }
    if (18..=100).contains(&age) {
        Ok(date)
    } else {
        Err(UserError::Validation("Nhân viên phải từ 18 đến 100 tuổi".into()))
    }
}

#[derive(Clone, Debug, Deserialize)]
pub struct CreateStaffProfile {
    pub employee_code: String,
    pub department: Option<String>,
    pub position: Option<String>,
    pub joined_at: Option<DateTime<Utc>>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Role {
    pub id: Uuid,
    pub name: String,
    pub code: String,
    pub description: Option<String>,
    pub authorities: Vec<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct CreateRole {
    pub name: String,
    pub code: String,
    pub description: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Authority {
    pub id: Uuid,
    pub name: String,
    pub code: String,
    pub description: Option<String>,
    pub parent_id: Option<Uuid>,
    /// Nhóm chức năng hiển thị trên ma trận phân quyền (system, customer, request…)
    pub module: String,
    pub sort_order: i16,
}

#[derive(Clone, Debug, Deserialize)]
pub struct CreateAuthority {
    pub name: String,
    pub code: String,
    pub description: Option<String>,
    pub parent_id: Option<Uuid>,
}

pub fn normalize_email(value: &str) -> Result<String, UserError> {
    let email = value.trim().to_ascii_lowercase();
    let valid = email.len() <= 254
        && email.split_once('@').is_some_and(|(local, domain)| {
            !local.is_empty()
                && domain.contains('.')
                && !domain.starts_with('.')
                && !domain.ends_with('.')
        });
    if valid {
        Ok(email)
    } else {
        Err(UserError::Validation("Email không đúng định dạng".into()))
    }
}

pub fn normalize_code(value: &str) -> Result<String, UserError> {
    let code = value.trim().to_ascii_lowercase().replace([' ', '-'], "_");
    // Dấu chấm dùng cho mã quyền theo nhóm, vd. `request.view_all`
    if code.is_empty()
        || code.len() > 80
        || code.starts_with('.')
        || code.ends_with('.')
        || !code
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '.')
    {
        return Err(UserError::Validation(
            "Mã chỉ gồm chữ cái, chữ số, dấu chấm, gạch dưới hoặc gạch ngang".into(),
        ));
    }
    Ok(code)
}

pub fn validate_person_name(value: &str, field: &str) -> Result<String, UserError> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > 160 {
        return Err(UserError::Validation(format!(
            "{} phải từ 1 đến 160 ký tự",
            match field { "full_name" => "Họ tên", "name" => "Tên", "department" => "Phòng ban", "position" => "Chức vụ", other => other }
        )));
    }
    Ok(value.to_owned())
}

pub fn validate_phone(value: Option<String>) -> Result<Option<String>, UserError> {
    let Some(phone) = value.map(|v| v.trim().to_owned()).filter(|v| !v.is_empty()) else {
        return Ok(None);
    };
    let digits = phone.chars().filter(|c| c.is_ascii_digit()).count();
    if !(7..=15).contains(&digits)
        || !phone
            .chars()
            .all(|c| c.is_ascii_digit() || matches!(c, '+' | '-' | ' ' | '(' | ')'))
    {
        return Err(UserError::Validation("Số điện thoại không hợp lệ".into()));
    }
    Ok(Some(phone))
}

pub fn normalize_username(value: Option<String>) -> Result<Option<String>, UserError> {
    let Some(username) = value
        .map(|v| v.trim().to_ascii_lowercase())
        .filter(|v| !v.is_empty())
    else {
        return Ok(None);
    };
    if username.chars().count() > 80
        || !username
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
    {
        return Err(UserError::Validation("Tên đăng nhập tối đa 80 ký tự, chỉ gồm chữ cái, chữ số, dấu chấm, gạch dưới hoặc gạch ngang".into()));
    }
    Ok(Some(username))
}

#[cfg(test)]
#[path = "domain/tests.rs"]
mod tests;

/// Một khách hàng trong danh sách quản lý (tài khoản chỉ có chức danh khách hàng)
#[derive(Clone, Debug, Serialize)]
pub struct CustomerSummary {
    pub id: Uuid,
    pub full_name: String,
    pub email: String,
    pub phone: Option<String>,
    pub status: UserStatus,
    /// `password`, `google` hoặc `facebook`
    pub auth_provider: String,
    pub last_login_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    /// `individual` hoặc `company`
    pub customer_type: String,
    pub company_name: Option<String>,
    pub address: Option<String>,
    pub note: Option<String>,
}

/// Hồ sơ khách hàng do Sales/CSKH ghi nhận
#[derive(Clone, Debug, Deserialize)]
pub struct CustomerInput {
    pub full_name: String,
    pub phone: String,
    #[serde(default = "individual")]
    pub customer_type: String,
    pub company_name: Option<String>,
    pub address: Option<String>,
    pub note: Option<String>,
}
fn individual() -> String {
    "individual".into()
}

/// Tạo khách hàng: tài khoản chưa có mật khẩu dùng được, khách tự đặt qua "Quên mật khẩu"
#[derive(Clone, Debug, Deserialize)]
pub struct CreateCustomer {
    pub email: String,
    #[serde(flatten)]
    pub profile: CustomerInput,
}

impl CustomerInput {
    pub fn validated(self) -> Result<Self, UserError> {
        let optional = |value: Option<String>, label: &str, max: usize| -> Result<Option<String>, UserError> {
            let value = value.map(|v| v.trim().to_owned()).filter(|v| !v.is_empty());
            if value.as_ref().is_some_and(|v| v.chars().count() > max) {
                return Err(UserError::Validation(format!("{label} tối đa {max} ký tự")));
            }
            Ok(value)
        };
        if !matches!(self.customer_type.as_str(), "individual" | "company") {
            return Err(UserError::Validation("Loại khách hàng không hợp lệ".into()));
        }
        let company_name = optional(self.company_name, "Tên công ty", 200)?;
        if self.customer_type == "company" && company_name.is_none() {
            return Err(UserError::Validation("Khách hàng doanh nghiệp phải có tên công ty".into()));
        }
        Ok(Self {
            full_name: validate_person_name(&self.full_name, "full_name")?,
            phone: validate_vn_phone(&self.phone)?,
            customer_type: self.customer_type,
            company_name,
            address: optional(self.address, "Địa chỉ", 255)?,
            note: optional(self.note, "Ghi chú", 1000)?,
        })
    }
}

/// Một thao tác quản trị cần ghi lại
#[derive(Clone, Debug)]
pub struct AuditEntry {
    pub actor_id: Uuid,
    pub action: &'static str,
    /// Tài khoản bị tác động (tên, email được chụp lại lúc ghi)
    pub target_user: Option<Uuid>,
    /// Đối tượng không phải tài khoản, vd. mã chức danh
    pub label: Option<String>,
    pub detail: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct AuditRecord {
    pub id: Uuid,
    pub actor_id: Uuid,
    pub actor_name: Option<String>,
    pub action: String,
    pub target_id: Option<Uuid>,
    pub target_label: String,
    pub detail: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct AuditQuery {
    pub q: Option<String>,
    pub action: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
pub struct AuditPage {
    pub items: Vec<AuditRecord>,
    pub total: i64,
}

/// Tìm kiếm + lọc + phân trang danh sách khách hàng (thực hiện hoàn toàn ở database)
#[derive(Clone, Debug, Default, Deserialize)]
pub struct CustomerQuery {
    pub q: Option<String>,
    pub status: Option<UserStatus>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
pub struct CustomerPage {
    pub items: Vec<CustomerSummary>,
    /// Tổng số khách hàng khớp bộ lọc (để hiển thị số trang)
    pub total: i64,
    pub active: i64,
    pub locked: i64,
}

/// Lọc danh bạ nhân sự (thực hiện ở database – không giới hạn cứng N tài khoản mới nhất rồi mới lọc)
#[derive(Clone, Debug, Default, Deserialize)]
pub struct DirectoryFilter {
    /// Chỉ người có chức danh này (vd. `event_manager`, `event_staff`)
    pub role: Option<String>,
    /// Tìm theo họ tên (không phân biệt hoa thường)
    pub q: Option<String>,
    /// true: chỉ tài khoản đang hoạt động (danh bạ cho người dùng); false: gồm cả tài khoản khóa (API nội bộ cần cờ `active`)
    #[serde(skip)]
    pub active_only: bool,
}

impl DirectoryFilter {
    /// Chuẩn hóa: mã chức danh chỉ gồm a-z, 0-9, `_`; từ khóa tối đa 100 ký tự
    pub fn normalized(mut self) -> Result<Self, UserError> {
        self.role = self.role.map(|r| r.trim().to_owned()).filter(|r| !r.is_empty());
        if self.role.as_ref().is_some_and(|r| r.len() > 50 || !r.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')) {
            return Err(UserError::Validation("role is invalid".into()));
        }
        self.q = self.q.map(|q| q.trim().to_owned()).filter(|q| !q.is_empty());
        if self.q.as_ref().is_some_and(|q| q.chars().count() > 100) {
            return Err(UserError::Validation("q is too long".into()));
        }
        Ok(self)
    }
}
