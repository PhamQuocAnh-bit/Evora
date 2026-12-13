-- Hồ sơ sự kiện – thông tin khách hàng bổ sung (CSKH ghi nhận khi lập hồ sơ): CMND/CCCD, ngày sinh, giới tính, nghề nghiệp
ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS customer_id_number VARCHAR(12);
ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS customer_birth_date DATE;
ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS customer_gender VARCHAR(10) CHECK (customer_gender IS NULL OR customer_gender IN ('male', 'female', 'other'));
ALTER TABLE event_requests ADD COLUMN IF NOT EXISTS customer_occupation VARCHAR(150);
