-- Danh sách khách hàng: tìm theo tên / email / SĐT (ILIKE '%...%') dùng chỉ mục trigram,
-- phân trang theo ngày tạo mới nhất dùng chỉ mục (created_at DESC, id DESC).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_users_search_trgm ON users
    USING gin ((lower(full_name || ' ' || email || ' ' || coalesce(phone, ''))) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_users_created ON users (created_at DESC, id DESC);
-- Lọc "chỉ có chức danh khách hàng" theo user_id
CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles (user_id, role_id);
