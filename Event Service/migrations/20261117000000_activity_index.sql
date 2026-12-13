-- T-703: "Hoạt động gần đây" đọc status_histories mới nhất trước (ORDER BY created_at DESC LIMIT n)
CREATE INDEX IF NOT EXISTS idx_status_histories_created ON status_histories (created_at DESC, id DESC);
