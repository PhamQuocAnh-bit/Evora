-- Hồ sơ nhân viên do admin tạo: thông tin bắt buộc theo nghiệp vụ quản lý người dùng
ALTER TABLE staff_profiles
    ADD COLUMN IF NOT EXISTS date_of_birth DATE,
    ADD COLUMN IF NOT EXISTS id_number VARCHAR(12),
    ADD COLUMN IF NOT EXISTS address VARCHAR(255);

-- Số CMND (9 số) hoặc CCCD (12 số), không trùng giữa các nhân viên
ALTER TABLE staff_profiles DROP CONSTRAINT IF EXISTS staff_profiles_id_number_check;
ALTER TABLE staff_profiles ADD CONSTRAINT staff_profiles_id_number_check
    CHECK (id_number IS NULL OR id_number ~ '^([0-9]{9}|[0-9]{12})$');
CREATE UNIQUE INDEX IF NOT EXISTS staff_profiles_id_number_key ON staff_profiles(id_number) WHERE id_number IS NOT NULL;

-- Mã nhân viên tự sinh: NV0001, NV0002…
CREATE SEQUENCE IF NOT EXISTS staff_code_seq START 1;
