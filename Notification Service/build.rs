// Biên dịch lại khi thư mục migrations đổi: sqlx::migrate! nhúng migration lúc biên dịch (T-402 – migration Identity mới không được áp vì nhị phân không build lại)
fn main() {
    println!("cargo:rerun-if-changed=migrations");
}
