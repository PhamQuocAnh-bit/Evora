# Kế hoạch – Gói sự kiện cố định
Spec: docs/superpowers/specs/2026-11-29-goi-su-kien-design.md (đã duyệt 29/11/2026)

Global: thư mục không phải git repo (không commit); backend kiểm bằng `cargo test` (Event Service), FE bằng `tsc` + `vite build`,
luồng thật bằng e2e trên DB TEST (start-backend -Test), cuối cùng trả backend về DB DEMO (chế độ đang dùng).

1. Domain (TDD): kiểu gói, `package_price` (cùng công thức báo giá), `package_matches` (cùng loại, khách ±30%, giá ≤ 120% ngân sách),
   `package_plan` (công việc gói → giai đoạn + công việc có ngày theo ngày tổ chức).
2. Migration `event_packages` / `event_package_items` / `event_package_tasks`, `event_requests.package_id`, 3 gói mẫu.
3. Repository + API: GET /packages (đang bán; Quản lý thấy cả ngừng bán), GET /packages/{id}, POST/PUT /packages (Quản lý/admin),
   PUT /requests/{id}/package {package_id|null} (CSKH phụ trách / Quản lý) – điền hồ sơ từ gói.
4. Kế hoạch: /plan/suggestions dùng công việc của gói khi hồ sơ có gói.
5. FE: API client + trang "Gói sự kiện" (danh sách + soạn: thông tin, hạng mục, công việc) + menu/route.
6. FE: khung "Gói phù hợp" trong tab Hồ sơ (áp dụng / bỏ gói).
7. FE: lập báo giá tự điền hạng mục gói (nhãn "Theo gói …").
8. E2E `scripts/e2e/packages.mjs` trên DB test + chạy lại bộ liên quan; trả về DB demo.
9. Tự review toàn bộ.
