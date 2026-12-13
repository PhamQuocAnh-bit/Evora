"""Nguồn dữ liệu DUY NHẤT cho mẫu báo giá theo loại sự kiện (góp ý GVHD 16/11/2026).

Sinh ra:
  1. Event Service/migrations/20261121000001_event_templates_seed.sql  (--sql)  – CHỈ sinh 1 lần trước khi migration chạy;
     sau khi đã áp dụng, sqlx kiểm checksum nên KHÔNG được sinh lại file này (muốn đổi giá ⇒ migration mới).
  2. docs/mau-bao-gia/Mau-bao-gia-theo-loai-su-kien.xlsx                (--xlsx)

Tham khảo báo giá thực tế "20260917 tsc 견적서 기술세미나.xlsx" (hội thảo kỹ thuật 4 ngày, 80 khách): cấu trúc
STT | Hạng mục | Diễn giải | ĐVT | SL | Số ngày | Đơn giá | Thành tiền | Ghi chú, cộng VAT 8%.
Mẫu của Evora thêm cột NỘI BỘ: đơn giá vốn, giá vốn, lãi gộp – quy tắc: tổng giá vốn (chi phí thực tế các gói công việc)
≤ 70–80% giá trị hợp đồng trước VAT, phần dư 20–30% = dự phòng rủi ro + lợi nhuận.

Cách tính số lượng theo quy mô khách (quantity_mode):
  fixed          SL = q
  per_guest      SL = q × số khách
  per_10_guests  SL = q × ⌈khách/10⌉   (bàn tiệc 10 người, quản trò…)
  per_50_guests  SL = q × ⌈khách/50⌉   (lễ tân, PG, xe 45 chỗ…)

Chạy:  python scripts/templates/event_templates.py --xlsx [--sql]
"""
from __future__ import annotations

import json
import math
import sys
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SQL_PATH = ROOT / "Event Service" / "migrations" / "20261121000001_event_templates_seed.sql"
XLSX_PATH = ROOT / "docs" / "mau-bao-gia" / "Mau-bao-gia-theo-loai-su-kien.xlsx"

# Ngưỡng biên lợi nhuận gộp trên doanh thu trước VAT (đồng bộ với domain/operations.rs)
MARGIN_MIN, MARGIN_MAX, RESERVE_RATE, VAT = 20, 30, 10, 8


def d(kind: str, name: str, qty: int | None = None, unit: str | None = None) -> dict:
    """Một dòng chi tiết: setup | staff (nhân sự) | material (vật tư) | equipment (thiết bị)"""
    return {"kind": kind, "name": name, "quantity": qty, "unit": unit}


def item(cat, name, unit, mode, qty, days, price, cost, details=(), note=None, desc=None):
    return dict(category=cat, item_name=name, unit=unit, quantity_mode=mode, quantity=qty, days=days,
                unit_price=price, unit_cost=cost, details=list(details), note=note, description=desc)


TEMPLATES = [
    dict(
        code="HOI_NGHI", name="Hội nghị / Hội thảo", event_type="Hội nghị / Hội thảo", base_guests=150, min_prep_days=21,
        staff_per_100=6, description="Hội nghị khách hàng, hội thảo chuyên đề, seminar kỹ thuật (tham khảo báo giá TSC 09/2026).",
        milestones=[(-30, "Ký hợp đồng, chốt địa điểm"), (-21, "Chốt agenda, diễn giả, danh sách khách mời"), (-14, "Duyệt key visual & file in ấn"),
                    (-7, "Xác nhận nhà cung cấp, gửi thư mời"), (-1, "Setup & tổng duyệt kỹ thuật"), (0, "Ngày tổ chức"), (5, "Nghiệm thu, quyết toán, báo cáo")],
        items=[
            item("Địa điểm", "Thuê hội trường 8h–18h", "Gói", "fixed", 1, 1, 60_000_000, 46_000_000,
                 [d("setup", "Hội trường kiểu rạp hát, bàn chủ tọa 6 ghế"), d("setup", "Phòng chờ VIP"), d("equipment", "Máy chiếu + màn chiếu phụ", 2, "bộ")]),
            item("Địa điểm", "Coffee break 2 lượt (sáng, chiều)", "Suất", "per_guest", 1, 1, 90_000, 65_000,
                 [d("material", "Bánh ngọt, trái cây, trà, cà phê"), d("staff", "Nhân viên phục vụ (của khách sạn)")]),
            item("Sân khấu & trang trí", "Sân khấu + backdrop chính 8m × 4m", "Gói", "fixed", 1, 1, 28_000_000, 20_500_000,
                 [d("setup", "Khung sắt, bạt hiflex in UV", 32, "m²"), d("material", "Bục phát biểu có logo", 1, "chiếc"),
                  d("material", "Hoa tươi bục + bàn chủ tọa", 1, "gói"), d("setup", "Thảm sân khấu", 32, "m²")]),
            item("Sân khấu & trang trí", "Phông check-in 6m × 2,5m", "m²", "fixed", 15, 1, 1_000_000, 720_000,
                 [d("setup", "Khung sắt + bạt in"), d("staff", "Thợ lắp dựng", 2, "người")]),
            item("Sân khấu & trang trí", "Standee chữ X 0,8m × 1,8m", "Chiếc", "fixed", 5, 1, 900_000, 600_000),
            item("Kỹ thuật", "Âm thanh hội nghị", "Gói", "fixed", 1, 1, 18_000_000, 13_500_000,
                 [d("equipment", "Loa line array", 2, "cặp"), d("equipment", "Micro không dây", 4, "chiếc"),
                  d("equipment", "Bàn mixer 16 kênh", 1, "bộ"), d("staff", "Kỹ thuật viên âm thanh", 1, "người")]),
            item("Kỹ thuật", "Màn LED P3.9 (6m × 3m)", "m²", "fixed", 18, 1, 550_000, 400_000,
                 [d("equipment", "Bộ xử lý hình ảnh + laptop trình chiếu"), d("staff", "Kỹ thuật viên LED", 1, "người")]),
            item("Kỹ thuật", "Ánh sáng sân khấu", "Gói", "fixed", 1, 1, 12_000_000, 8_800_000,
                 [d("equipment", "Đèn par LED", 16, "chiếc"), d("equipment", "Đèn follow", 2, "chiếc")]),
            item("Nhân sự", "MC chuyên nghiệp (tổng duyệt + chính thức)", "Người", "fixed", 1, 1, 8_000_000, 6_000_000),
            item("Nhân sự", "Lễ tân đón tiếp, check-in", "Người", "per_50_guests", 2, 1, 900_000, 650_000,
                 [d("material", "Đồng phục lễ tân"), d("equipment", "Máy quét QR check-in", 2, "chiếc")]),
            item("Nhân sự", "Điều phối sự kiện (coordinator)", "Người", "fixed", 3, 2, 1_500_000, 1_050_000, note="Gồm ngày setup"),
            item("Ẩm thực", "Tiệc buffet trưa", "Suất", "per_guest", 1, 1, 350_000, 270_000, note="Chưa gồm đồ uống có cồn"),
            item("Ấn phẩm", "In tài liệu, thư mời, thẻ đeo, bảng tên", "Bộ", "per_guest", 1, 1, 120_000, 80_000),
            item("Truyền thông", "Thiết kế key visual + bộ nhận diện", "Gói", "fixed", 1, 1, 6_000_000, 3_600_000),
            item("Media", "Chụp ảnh cả ngày + quay video highlight", "Gói", "fixed", 1, 1, 15_000_000, 10_800_000,
                 [d("staff", "Thợ ảnh", 1, "người"), d("staff", "Quay phim gimbal", 1, "người"), d("setup", "Dựng clip highlight 2–3 phút")]),
            item("Hậu cần", "Vận chuyển, lắp đặt, tháo dỡ (2 lượt)", "Gói", "fixed", 1, 1, 8_000_000, 6_000_000),
        ],
    ),
    dict(
        code="GALA", name="Gala dinner / Tiệc cuối năm", event_type="Gala dinner / Tiệc cuối năm", base_guests=300, min_prep_days=30,
        staff_per_100=5, description="Year End Party, gala tri ân khách hàng, tiệc kỷ niệm thành lập.",
        milestones=[(-45, "Ký hợp đồng, đặt cọc địa điểm"), (-30, "Chốt concept, kịch bản, nghệ sĩ"), (-14, "Duyệt thiết kế sân khấu & trang trí"),
                    (-7, "Chốt số khách, sơ đồ bàn, menu"), (-1, "Setup & tổng duyệt"), (0, "Đêm gala"), (7, "Nghiệm thu, quyết toán")],
        items=[
            item("Tiệc", "Tiệc set menu 8 món (gồm phục vụ)", "Suất", "per_guest", 1, 1, 850_000, 680_000, note="Đã gồm phí phục vụ của khách sạn"),
            item("Tiệc", "Đồ uống (bia, nước ngọt) theo bàn", "Bàn", "per_10_guests", 1, 1, 1_200_000, 900_000),
            item("Sân khấu & trang trí", "Sân khấu chính 12m × 6m + backdrop", "Gói", "fixed", 1, 1, 45_000_000, 33_000_000,
                 [d("setup", "Sân khấu khung nhôm cao 0,8m", 72, "m²"), d("setup", "Runway giữa sảnh", 1, "bộ"), d("staff", "Đội lắp dựng", 8, "người")]),
            item("Kỹ thuật", "Màn LED P3.9 sân khấu", "m²", "fixed", 40, 1, 550_000, 400_000),
            item("Kỹ thuật", "Âm thanh, ánh sáng biểu diễn", "Gói", "fixed", 1, 1, 55_000_000, 41_000_000,
                 [d("equipment", "Đèn moving head", 24, "chiếc"), d("equipment", "Laser + máy khói lạnh", 1, "bộ"),
                  d("equipment", "Loa line array + sub", 1, "hệ thống"), d("staff", "Kỹ thuật âm thanh, ánh sáng", 4, "người")]),
            item("Sân khấu & trang trí", "Trang trí bàn tiệc (khăn, hoa, nến)", "Bàn", "per_10_guests", 1, 1, 1_500_000, 1_050_000),
            item("Sân khấu & trang trí", "Cổng chào + photobooth", "Gói", "fixed", 1, 1, 18_000_000, 12_600_000),
            item("Biểu diễn", "Ca sĩ khách mời", "Người", "fixed", 1, 1, 60_000_000, 50_000_000, note="Giá thay đổi theo nghệ sĩ"),
            item("Biểu diễn", "Nhóm múa / tiết mục mở màn", "Tiết mục", "fixed", 2, 1, 8_000_000, 5_800_000),
            item("Nhân sự", "MC song ngữ", "Người", "fixed", 1, 1, 15_000_000, 11_000_000),
            item("Biểu diễn", "Hiệu ứng pháo sáng lạnh, pháo giấy", "Gói", "fixed", 1, 1, 9_000_000, 6_300_000),
            item("Nhân sự", "Lễ tân, hậu cần", "Người", "per_50_guests", 2, 1, 900_000, 650_000),
            item("Nhân sự", "Đạo diễn chương trình & kịch bản", "Gói", "fixed", 1, 1, 20_000_000, 12_000_000),
            item("Media", "Chụp ảnh, quay phim, livestream", "Gói", "fixed", 1, 1, 25_000_000, 18_000_000),
            item("Quà tặng", "Quà bốc thăm may mắn", "Gói", "fixed", 1, 1, 20_000_000, 17_500_000),
            item("Hậu cần", "Vận chuyển, lắp đặt, tháo dỡ", "Gói", "fixed", 1, 1, 10_000_000, 7_500_000),
        ],
    ),
    dict(
        code="KHAI_TRUONG", name="Khai trương / Khánh thành", event_type="Lễ khai trương / Khánh thành", base_guests=150, min_prep_days=14,
        staff_per_100=4, description="Khai trương cửa hàng, showroom, khánh thành nhà máy – thường ngoài trời.",
        milestones=[(-21, "Ký hợp đồng, xin phép địa phương"), (-14, "Chốt kịch bản nghi lễ, khách VIP"), (-7, "Duyệt thiết kế, đặt hoa & lân"),
                    (-1, "Dựng nhà bạt, sân khấu, tổng duyệt"), (0, "Lễ khai trương"), (3, "Thu hồi thiết bị, quyết toán")],
        items=[
            item("Sân khấu & trang trí", "Sân khấu + backdrop ngoài trời 6m × 3m", "Gói", "fixed", 1, 1, 18_000_000, 13_000_000),
            item("Địa điểm", "Nhà bạt không gian sự kiện", "m²", "fixed", 200, 1, 120_000, 85_000,
                 [d("setup", "Khung nhôm, bạt trắng chống thấm"), d("material", "Thảm đỏ lối đi", 50, "m²")]),
            item("Địa điểm", "Bàn ghế khách mời (bọc khăn, nơ)", "Bộ", "per_guest", 1, 1, 60_000, 40_000),
            item("Kỹ thuật", "Âm thanh, ánh sáng ngoài trời", "Gói", "fixed", 1, 1, 15_000_000, 11_000_000),
            item("Sân khấu & trang trí", "Lẵng hoa, cổng hoa tươi", "Gói", "fixed", 1, 1, 12_000_000, 8_500_000),
            item("Biểu diễn", "Múa lân sư rồng (8 lân + 1 rồng)", "Đoàn", "fixed", 1, 1, 18_000_000, 13_500_000),
            item("Nghi lễ", "Bộ nghi thức cắt băng (khay, kéo, băng đỏ, găng tay)", "Bộ", "fixed", 1, 1, 3_500_000, 2_200_000),
            item("Sân khấu & trang trí", "Bóng bay, pháo giấy, pháo kim tuyến", "Gói", "fixed", 1, 1, 6_000_000, 4_000_000),
            item("Nhân sự", "MC", "Người", "fixed", 1, 1, 6_000_000, 4_500_000),
            item("Nhân sự", "Lễ tân / PG áo dài", "Người", "per_50_guests", 2, 1, 900_000, 650_000),
            item("Ẩm thực", "Tiệc nhẹ teabreak", "Suất", "per_guest", 1, 1, 120_000, 85_000),
            item("Quà tặng", "Quà tặng khách mời", "Phần", "per_guest", 1, 1, 150_000, 115_000),
            item("Media", "Chụp ảnh + quay flycam", "Gói", "fixed", 1, 1, 9_000_000, 6_300_000),
            item("Pháp lý", "Thủ tục, giấy phép với địa phương", "Gói", "fixed", 1, 1, 3_000_000, 2_000_000),
            item("Hậu cần", "Vận chuyển, lắp đặt, tháo dỡ", "Gói", "fixed", 1, 1, 5_000_000, 3_700_000),
        ],
    ),
    dict(
        code="RA_MAT", name="Ra mắt sản phẩm", event_type="Ra mắt sản phẩm", base_guests=250, min_prep_days=30,
        staff_per_100=6, description="Product launch có báo chí, KOL, khu trải nghiệm sản phẩm.",
        milestones=[(-45, "Ký hợp đồng, chốt concept reveal"), (-30, "Chốt KOL, danh sách báo chí"), (-21, "Duyệt 3D mapping / video reveal"),
                    (-10, "Hoàn thiện press kit, booth demo"), (-1, "Setup & tổng duyệt reveal"), (0, "Lễ ra mắt"), (7, "Báo cáo truyền thông, quyết toán")],
        items=[
            item("Địa điểm", "Thuê ballroom 1 ngày", "Gói", "fixed", 1, 1, 70_000_000, 55_000_000),
            item("Kỹ thuật", "Màn LED P2.6 khổ lớn", "m²", "fixed", 50, 1, 750_000, 550_000),
            item("Sân khấu & trang trí", "Sân khấu, bục reveal, cơ khí nâng hạ", "Gói", "fixed", 1, 1, 35_000_000, 25_000_000),
            item("Kỹ thuật", "Âm thanh, ánh sáng, hiệu ứng reveal", "Gói", "fixed", 1, 1, 45_000_000, 33_500_000),
            item("Trải nghiệm", "Booth trải nghiệm sản phẩm", "Booth", "fixed", 4, 1, 12_000_000, 8_600_000,
                 [d("setup", "Booth 3m × 3m thiết kế riêng"), d("equipment", "Màn hình 55\"", 1, "chiếc"), d("staff", "PG demo", 2, "người")]),
            item("Trải nghiệm", "3D mapping / video reveal", "Gói", "fixed", 1, 1, 30_000_000, 20_000_000),
            item("Nhân sự", "MC", "Người", "fixed", 1, 1, 12_000_000, 9_000_000),
            item("Truyền thông", "KOL / Influencer tham dự & đăng bài", "Người", "fixed", 2, 1, 25_000_000, 21_000_000),
            item("Truyền thông", "Mời báo chí, PR, press kit", "Gói", "fixed", 1, 1, 30_000_000, 22_000_000),
            item("Nhân sự", "PG/PB giới thiệu sản phẩm", "Người", "per_50_guests", 2, 1, 1_200_000, 850_000),
            item("Ẩm thực", "Tiệc cocktail", "Suất", "per_guest", 1, 1, 450_000, 340_000),
            item("Media", "Livestream đa nền tảng", "Gói", "fixed", 1, 1, 18_000_000, 12_500_000),
            item("Media", "Chụp ảnh, quay phim, dựng clip", "Gói", "fixed", 1, 1, 20_000_000, 14_000_000),
            item("Truyền thông", "Key visual + ấn phẩm", "Gói", "fixed", 1, 1, 15_000_000, 9_500_000),
            item("Hậu cần", "Vận chuyển, lắp dựng, tháo dỡ", "Gói", "fixed", 1, 1, 12_000_000, 9_000_000),
        ],
    ),
    dict(
        code="TRIEN_LAM", name="Triển lãm / Hội chợ", event_type="Triển lãm / Hội chợ", base_guests=500, min_prep_days=45,
        staff_per_100=3, description="Triển lãm 3 ngày, khu gian hàng tiêu chuẩn (tham khảo khu gian hàng của báo giá TSC).",
        milestones=[(-60, "Ký hợp đồng, giữ mặt bằng"), (-45, "Chốt sơ đồ gian hàng, đơn vị tham gia"), (-21, "Duyệt thiết kế gian, biển chỉ dẫn"),
                    (-7, "Hoàn tất truyền thông, phiên dịch"), (-2, "Lắp dựng gian hàng, nghiệm thu điện"), (0, "Khai mạc"), (5, "Tháo dỡ, quyết toán")],
        items=[
            item("Gian hàng", "Gian hàng tiêu chuẩn 3m × 3m × 2,5m", "Gian", "fixed", 20, 1, 6_000_000, 4_500_000,
                 [d("setup", "Vách gian hàng + trán gian hàng"), d("material", "Thảm trải sàn", 9, "m²"),
                  d("equipment", "1 đường điện cơ bản (không nấu ăn)"), d("material", "Bàn", 1, "chiếc"), d("material", "Ghế", 2, "chiếc")]),
            item("Địa điểm", "Thuê mặt bằng triển lãm", "m²", "fixed", 400, 3, 120_000, 95_000),
            item("Sân khấu & trang trí", "Sân khấu khai mạc + backdrop", "Gói", "fixed", 1, 1, 25_000_000, 18_000_000),
            item("Kỹ thuật", "Âm thanh, ánh sáng khai mạc", "Gói", "fixed", 1, 1, 15_000_000, 11_000_000),
            item("Kỹ thuật", "Hệ thống điện, chiếu sáng chung", "Gói", "fixed", 1, 1, 20_000_000, 15_000_000),
            item("Sân khấu & trang trí", "Biển chỉ dẫn, sơ đồ, standee", "Gói", "fixed", 1, 1, 12_000_000, 8_000_000),
            item("Nhân sự", "Bảo vệ, an ninh 24/24", "Người", "fixed", 4, 3, 700_000, 520_000),
            item("Hậu cần", "Vệ sinh môi trường", "Ngày", "fixed", 1, 3, 3_000_000, 2_200_000),
            item("Nhân sự", "Lễ tân, điều phối khu vực", "Người", "fixed", 6, 3, 900_000, 650_000),
            item("Nhân sự", "Phiên dịch tại gian hàng", "Người", "fixed", 4, 3, 2_500_000, 1_900_000),
            item("Ẩm thực", "Nước uống phục vụ khách tham quan", "Chai", "per_guest", 1, 1, 10_000, 6_000),
            item("Hậu cần", "Vận chuyển, lắp dựng, tháo dỡ gian hàng (2 lượt)", "Gói", "fixed", 1, 1, 15_000_000, 11_000_000),
            item("Truyền thông", "Truyền thông, quảng bá", "Gói", "fixed", 1, 1, 20_000_000, 14_000_000),
            item("Pháp lý", "Bảo hiểm cháy nổ, giấy phép", "Gói", "fixed", 1, 1, 8_000_000, 6_000_000),
        ],
    ),
    dict(
        code="TEAM_BUILDING", name="Team building / Du lịch sự kiện", event_type="Team building", base_guests=100, min_prep_days=21,
        staff_per_100=5, description="Team building 2 ngày 1 đêm kết hợp gala BBQ.",
        milestones=[(-30, "Ký hợp đồng, khảo sát địa điểm"), (-21, "Chốt kịch bản game, chia đội"), (-10, "Đặt xe, khách sạn, đồng phục"),
                    (-3, "Danh sách đoàn, mua bảo hiểm"), (0, "Khởi hành"), (5, "Quyết toán, gửi ảnh & video")],
        items=[
            item("Địa điểm", "Thuê bãi biển / khu team building", "Gói", "fixed", 1, 1, 10_000_000, 7_500_000),
            item("Chương trình", "Kịch bản & quản trò chính", "Gói", "fixed", 1, 1, 12_000_000, 7_800_000),
            item("Nhân sự", "Quản trò phụ / hướng dẫn viên", "Người", "per_10_guests", 1, 1, 1_000_000, 700_000),
            item("Chương trình", "Dụng cụ trò chơi", "Suất", "per_guest", 1, 1, 120_000, 80_000),
            item("Kỹ thuật", "Âm thanh di động + MC game", "Gói", "fixed", 1, 1, 8_000_000, 5_800_000),
            item("Vật tư", "Áo đồng phục, băng đô, cờ đội", "Bộ", "per_guest", 1, 1, 150_000, 105_000),
            item("Vận chuyển", "Xe 45 chỗ đưa đón", "Xe", "per_50_guests", 1, 2, 6_500_000, 5_200_000),
            item("Ẩm thực", "Gala BBQ tối", "Suất", "per_guest", 1, 1, 450_000, 340_000),
            item("Kỹ thuật", "Âm thanh, ánh sáng gala tối", "Gói", "fixed", 1, 1, 15_000_000, 11_000_000),
            item("Pháp lý", "Bảo hiểm du lịch", "Người", "per_guest", 1, 1, 40_000, 28_000),
            item("Ẩm thực", "Nước uống, trái cây trong game", "Suất", "per_guest", 1, 1, 60_000, 40_000),
            item("Quà tặng", "Giải thưởng, cúp, huy chương", "Gói", "fixed", 1, 1, 6_000_000, 4_800_000),
            item("Hậu cần", "Y tế, cứu hộ", "Gói", "fixed", 1, 1, 3_000_000, 2_100_000),
            item("Media", "Chụp ảnh + flycam", "Gói", "fixed", 1, 1, 10_000_000, 7_000_000),
        ],
    ),
]


def quantity(it: dict, guests: int) -> int:
    q, mode = it["quantity"], it["quantity_mode"]
    if mode == "per_guest":
        return q * guests
    if mode == "per_10_guests":
        return q * math.ceil(guests / 10)
    if mode == "per_50_guests":
        return q * math.ceil(guests / 50)
    return q


def totals(t: dict, guests: int | None = None) -> tuple[int, int]:
    guests = guests or t["base_guests"]
    revenue = sum(quantity(i, guests) * i["days"] * i["unit_price"] for i in t["items"])
    cost = sum(quantity(i, guests) * i["days"] * i["unit_cost"] for i in t["items"])
    return revenue, cost


def check() -> None:
    for t in TEMPLATES:
        for guests in (t["base_guests"] // 2, t["base_guests"], t["base_guests"] * 2):
            revenue, cost = totals(t, guests)
            margin = (revenue - cost) * 100 / revenue
            print(f"{t['code']:<14} {guests:>4} khách  doanh thu {revenue:>14,}  giá vốn {cost:>14,}  biên {margin:5.1f}%")
            assert MARGIN_MIN <= margin <= MARGIN_MAX, f"{t['code']} biên {margin:.1f}% ngoài {MARGIN_MIN}–{MARGIN_MAX}%"


# ---------------------------------------------------------------- SQL
def q(value) -> str:
    if value is None:
        return "NULL"
    if isinstance(value, (int, float)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def write_sql() -> None:
    if SQL_PATH.exists():
        sys.exit(f"{SQL_PATH.name} đã tồn tại – migration đã áp dụng thì không sinh lại (checksum sqlx). Đổi giá ⇒ migration mới.")
    out = ["-- SINH TỰ ĐỘNG từ scripts/templates/event_templates.py – KHÔNG sửa tay (đổi giá ⇒ migration mới).",
           "-- Mẫu báo giá theo loại sự kiện (góp ý GVHD 16/11/2026): hạng mục + chi tiết setup / nhân sự / vật tư + đơn giá vốn.", ""]
    for order, t in enumerate(TEMPLATES, 1):
        milestones = json.dumps([{"offset_days": o, "title": title} for o, title in t["milestones"]], ensure_ascii=False)
        out.append(
            "INSERT INTO event_templates(code,name,event_type,description,base_guests,min_prep_days,staff_per_100_guests,milestones,sort_order) VALUES("
            + ",".join([q(t["code"]), q(t["name"]), q(t["event_type"]), q(t["description"]), q(t["base_guests"]), q(t["min_prep_days"]),
                        q(t["staff_per_100"]), q(milestones) + "::jsonb", q(order)]) + ");")
        for line, it in enumerate(t["items"], 1):
            out.append(
                "INSERT INTO event_template_items(id,template_code,line_no,category,item_name,description,unit,quantity_mode,quantity,days,unit_price,unit_cost,details,note) VALUES("
                + ",".join([q(str(uuid.uuid5(uuid.NAMESPACE_URL, f"evora:{t['code']}:{line}"))), q(t["code"]), q(line), q(it["category"]), q(it["item_name"]),
                            q(it["description"]), q(it["unit"]), q(it["quantity_mode"]), q(it["quantity"]), q(it["days"]), q(it["unit_price"]),
                            q(it["unit_cost"]), q(json.dumps(it["details"], ensure_ascii=False)) + "::jsonb", q(it["note"])]) + ");")
        out.append("")
    SQL_PATH.write_text("\n".join(out), encoding="utf-8")
    print("Đã ghi", SQL_PATH)


# ---------------------------------------------------------------- Excel
def write_xlsx() -> None:
    from openpyxl import Workbook
    from openpyxl.formatting.rule import FormulaRule
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter

    thin = Side(style="thin", color="BFC5D2")
    box = Border(left=thin, right=thin, top=thin, bottom=thin)
    head = PatternFill("solid", fgColor="1F3A5F")
    internal = PatternFill("solid", fgColor="5B6474")
    group = PatternFill("solid", fgColor="E8EEF7")
    soft = PatternFill("solid", fgColor="F4F6FA")
    white_bold = Font(bold=True, color="FFFFFF")
    money_fmt = '#,##0'
    wrap = Alignment(wrap_text=True, vertical="top")
    kinds = {"setup": "Setup", "staff": "Nhân sự", "material": "Vật tư", "equipment": "Thiết bị"}
    modes = {"fixed": "Cố định", "per_guest": "× số khách", "per_10_guests": "× ⌈khách/10⌉", "per_50_guests": "× ⌈khách/50⌉"}

    wb = Workbook()
    guide = wb.active
    guide.title = "Hướng dẫn"
    lines = [
        ("MẪU BÁO GIÁ THEO LOẠI SỰ KIỆN – EVORA", True),
        ("Nguồn: scripts/templates/event_templates.py (cùng dữ liệu với bảng event_templates trong hệ thống). Tham khảo báo giá thực tế hội thảo TSC 09/2026.", False),
        ("", False),
        ("Cách dùng", True),
        ("1. Chọn sheet đúng loại sự kiện, nhập SỐ KHÁCH ở ô màu vàng – số lượng các hạng mục tính theo khách tự cập nhật.", False),
        ("2. Cột A–J là phần gửi khách hàng. Cột L–O (nền xám, NỘI BỘ) là giá vốn – XÓA hoặc ẩn trước khi gửi khách.", False),
        ("3. Cột 'Chi tiết setup / nhân sự / vật tư' liệt kê cụ thể những gì bao gồm trong hạng mục để khách và đội triển khai cùng hiểu.", False),
        ("", False),
        ("Quy tắc tài chính (bắt buộc)", True),
        (f"• Tổng giá vốn (= tổng chi phí thực tế các gói công việc) phải ≤ {100 - MARGIN_MIN}% giá trị hợp đồng trước VAT.", False),
        (f"• Biên lợi nhuận gộp mục tiêu {MARGIN_MIN}–{MARGIN_MAX}%: trong đó dự phòng rủi ro {RESERVE_RATE}% doanh thu, phần còn lại là lợi nhuận.", False),
        (f"• Biên < {MARGIN_MIN}%: KHÔNG gửi báo giá (hệ thống chặn). Biên > {MARGIN_MAX}%: cảnh báo giá có thể kém cạnh tranh.", False),
        (f"• VAT {VAT}% tính trên (tạm tính − chiết khấu).", False),
        ("", False),
        ("Cách tính số lượng", True),
        *[(f"• {label}: {mode}", False) for mode, label in modes.items()],
    ]
    for r, (text, bold) in enumerate(lines, 1):
        cell = guide.cell(row=r, column=1, value=text)
        cell.font = Font(bold=bold, size=14 if r == 1 else 11, color="1F3A5F" if bold else "000000")
    guide.column_dimensions["A"].width = 130

    summary = wb.create_sheet("Tổng hợp")
    summary_head = ["Loại sự kiện", "Mã mẫu", "Số khách chuẩn", "Thời gian chuẩn bị tối thiểu (ngày)", "Nhân sự / 100 khách",
                    "Doanh thu trước VAT", "Giá vốn", "Biên LN gộp", "Dự phòng rủi ro", "Lợi nhuận kỳ vọng", "Sheet"]
    for c, text in enumerate(summary_head, 1):
        cell = summary.cell(row=1, column=c, value=text)
        cell.fill, cell.font, cell.border, cell.alignment = head, white_bold, box, Alignment(wrap_text=True, vertical="center")

    ms = wb.create_sheet("Mốc kiểm soát")
    for c, text in enumerate(["Loại sự kiện", "Mốc (ngày so với ngày tổ chức)", "Nội dung kiểm tra"], 1):
        cell = ms.cell(row=1, column=c, value=text)
        cell.fill, cell.font, cell.border = head, white_bold, box
    ms_row = 2

    for t in TEMPLATES:
        ws = wb.create_sheet(t["code"])
        ws.sheet_view.showGridLines = False
        ws["A1"] = f"BÁO GIÁ DỊCH VỤ – {t['name'].upper()}"
        ws["A1"].font = Font(bold=True, size=16, color="1F3A5F")
        ws["A2"] = t["description"]
        info = [("Khách hàng", ""), ("Tên sự kiện", ""), ("Thời gian", ""), ("Địa điểm", ""), ("Số khách dự kiến", t["base_guests"])]
        for i, (label, value) in enumerate(info, 4):
            ws.cell(row=i, column=1, value=label).font = Font(bold=True)
            cell = ws.cell(row=i, column=3, value=value)
            cell.border = box
        guests_cell = "C8"
        ws[guests_cell].fill = PatternFill("solid", fgColor="FFF2B3")
        ws[guests_cell].font = Font(bold=True, size=12)

        header_row = 10
        cols = ["STT", "Nhóm / hạng mục", "Diễn giải", "Chi tiết setup / nhân sự / vật tư", "ĐVT", "Cách tính SL", "SL", "Số ngày",
                "Đơn giá (₫)", "Thành tiền (₫)", "", "Đơn giá vốn (₫)", "Giá vốn (₫)", "Lãi gộp (₫)", "Biên %"]
        widths = [6, 26, 34, 52, 9, 13, 9, 8, 15, 17, 2, 15, 17, 16, 9]
        for c, (text, width) in enumerate(zip(cols, widths), 1):
            ws.column_dimensions[get_column_letter(c)].width = width
            if not text:
                continue
            cell = ws.cell(row=header_row, column=c, value=text)
            cell.fill = internal if c >= 12 else head
            cell.font, cell.border = white_bold, box
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        ws.cell(row=header_row - 1, column=12, value="NỘI BỘ – không gửi khách hàng").font = Font(bold=True, color="5B6474")

        row = header_row + 1
        first_item_row = row
        roman = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII"]
        categories = list(dict.fromkeys(i["category"] for i in t["items"]))
        item_rows = []
        for gi, cat in enumerate(categories):
            ws.cell(row=row, column=1, value=roman[gi])
            ws.cell(row=row, column=2, value=cat.upper())
            for c in range(1, 11):
                ws.cell(row=row, column=c).fill = group
                ws.cell(row=row, column=c).font = Font(bold=True)
                ws.cell(row=row, column=c).border = box
            row += 1
            for n, it in enumerate([i for i in t["items"] if i["category"] == cat], 1):
                detail = "\n".join(f"+ {kinds[x['kind']]}: {x['name']}" + (f" – {x['quantity']} {x['unit'] or ''}".rstrip() if x["quantity"] else "")
                                   for x in it["details"])
                base_q, mode = it["quantity"], it["quantity_mode"]
                qty_formula = {"fixed": f"={base_q}", "per_guest": f"={base_q}*{guests_cell}",
                               "per_10_guests": f"={base_q}*ROUNDUP({guests_cell}/10,0)", "per_50_guests": f"={base_q}*ROUNDUP({guests_cell}/50,0)"}[mode]
                values = [n, it["item_name"], it["description"] or it["note"] or "", detail, it["unit"], modes[mode], qty_formula, it["days"],
                          it["unit_price"], f"=G{row}*H{row}*I{row}", None, it["unit_cost"], f"=G{row}*H{row}*L{row}", f"=J{row}-M{row}",
                          f'=IF(J{row}=0,"",N{row}/J{row})']
                for c, value in enumerate(values, 1):
                    if c == 11:
                        continue
                    cell = ws.cell(row=row, column=c, value=value)
                    cell.border, cell.alignment = box, wrap
                    if c in (9, 10, 12, 13, 14):
                        cell.number_format = money_fmt
                    if c == 15:
                        cell.number_format = "0.0%"
                    if c >= 12:
                        cell.fill = soft
                item_rows.append(row)
                row += 1
        last = row - 1
        rng = lambda col: f"{col}{first_item_row}:{col}{last}"  # noqa: E731

        row += 1
        labels = [("Cộng (tạm tính)", f"=SUM({rng('J')})"), ("Chiết khấu", 0), ("Thành tiền trước VAT", f"=J{row}-J{row + 1}"),
                  (f"Thuế VAT {VAT}%", f"=ROUND(J{row + 2}*{VAT}/100,0)"), ("TỔNG CỘNG", f"=J{row + 2}+J{row + 3}")]
        for i, (label, formula) in enumerate(labels):
            ws.cell(row=row + i, column=9, value=label).font = Font(bold=True)
            cell = ws.cell(row=row + i, column=10, value=formula)
            cell.number_format, cell.border, cell.font = money_fmt, box, Font(bold=True, size=12 if i == 4 else 11)
        net = f"J{row + 2}"
        internal_rows = [("Tổng giá vốn", f"=SUM({rng('M')})", money_fmt), ("Lãi gộp", f"={net}-M{row}", money_fmt),
                         ("Biên LN gộp", f"=IF({net}=0,0,M{row + 1}/{net})", "0.0%"),
                         (f"Dự phòng rủi ro ({RESERVE_RATE}% DT)", f"=ROUND({net}*{RESERVE_RATE}/100,0)", money_fmt),
                         ("Lợi nhuận kỳ vọng", f"=M{row + 1}-M{row + 3}", money_fmt),
                         ("Kiểm tra quy tắc", f'=IF(M{row + 2}<{MARGIN_MIN}%,"KHÔNG ĐẠT – biên < {MARGIN_MIN}%",IF(M{row + 2}>{MARGIN_MAX}%,"Cao – xem lại tính cạnh tranh","ĐẠT {MARGIN_MIN}–{MARGIN_MAX}%"))', None),
                         (f"Trần chi phí gói công việc ({100 - MARGIN_MIN}% HĐ)", f"=ROUND({net}*{100 - MARGIN_MIN}/100,0)", money_fmt)]
        for i, (label, formula, fmt) in enumerate(internal_rows):
            ws.cell(row=row + i, column=12, value=label).font = Font(bold=True, color="5B6474")
            cell = ws.cell(row=row + i, column=13, value=formula)
            cell.border, cell.font, cell.fill = box, Font(bold=True), soft
            if fmt:
                cell.number_format = fmt
        check_cell = f"M{row + 5}"
        ws.conditional_formatting.add(check_cell, FormulaRule(formula=[f'LEFT({check_cell},3)="KHÔ"'], fill=PatternFill("solid", fgColor="F8C9C4")))
        ws.conditional_formatting.add(check_cell, FormulaRule(formula=[f'LEFT({check_cell},3)="ĐẠT"'], fill=PatternFill("solid", fgColor="C8EBD2")))

        note_row = row + 9
        notes = ["Ghi chú:",
                 "- Báo giá có hiệu lực 14 ngày kể từ ngày phát hành; địa điểm chưa được giữ chỗ cho đến khi ký hợp đồng.",
                 "- Phát sinh ngoài báo giá (thay đổi yêu cầu trong quá trình thực hiện) được thống nhất qua kênh Yêu cầu thay đổi trên Evora trước khi thực hiện.",
                 "- Thanh toán: đặt cọc 40% khi ký hợp đồng, 50% trước sự kiện 7 ngày, 10% sau nghiệm thu."]
        for i, text in enumerate(notes):
            ws.cell(row=note_row + i, column=1, value=text).font = Font(bold=i == 0, italic=i > 0)
        ws.freeze_panes = ws.cell(row=header_row + 1, column=3)

        r = TEMPLATES.index(t) + 2
        revenue, cost = totals(t)
        values = [t["name"], t["code"], t["base_guests"], t["min_prep_days"], t["staff_per_100"], f"='{t['code']}'!{net}",
                  f"='{t['code']}'!M{row}", f"='{t['code']}'!M{row + 2}", f"='{t['code']}'!M{row + 3}", f"='{t['code']}'!M{row + 4}", t["code"]]
        for c, value in enumerate(values, 1):
            cell = summary.cell(row=r, column=c, value=value)
            cell.border = box
            cell.number_format = "0.0%" if c == 8 else money_fmt if c in (6, 7, 9, 10) else "General"
        for offset, title in t["milestones"]:
            for c, value in enumerate([t["name"], f"D{offset:+d}" if offset else "D0", title], 1):
                ms.cell(row=ms_row, column=c, value=value).border = box
            ms_row += 1
        print(f"  {t['code']}: {len(t['items'])} hạng mục, chuẩn {t['base_guests']} khách → {revenue:,} ₫ / giá vốn {cost:,} ₫")

    for c, width in enumerate([30, 16, 14, 18, 14, 18, 18, 12, 16, 18, 16], 1):
        summary.column_dimensions[get_column_letter(c)].width = width
    for c, width in enumerate([30, 16, 60], 1):
        ms.column_dimensions[get_column_letter(c)].width = width
    XLSX_PATH.parent.mkdir(parents=True, exist_ok=True)
    wb.save(XLSX_PATH)
    print("Đã ghi", XLSX_PATH)


if __name__ == "__main__":
    check()
    if "--sql" in sys.argv:
        write_sql()
    if "--xlsx" in sys.argv:
        write_xlsx()
