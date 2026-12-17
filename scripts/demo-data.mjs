// Nội dung kịch bản demo (seed-demo.mjs dùng). Tên công ty là giả định. Hạng mục lấy đúng danh mục hồ sơ
// (Front-end/src/screens/requests/supportScope.ts) nên hồ sơ ↔ báo giá ↔ kế hoạch khớp nhau từng dòng.

/** Đơn giá hạng mục: [đơn vị, số lượng (theo số khách), đơn giá, tỷ lệ giá vốn, chi tiết kèm theo] */
const per = (n) => (g) => Math.max(1, Math.ceil(g / n))
const each = (g) => g
export const PRICES = {
  'Concept, chủ đề sự kiện': ['Gói', 1, 15_000_000, 0.6],
  'Kịch bản chương trình': ['Bộ', 1, 12_000_000, 0.6],
  'Kịch bản kỹ thuật': ['Bộ', 1, 6_000_000, 0.6],
  'Dịch vụ gửi thư mời, xác nhận tham dự (RSVP)': ['Khách', each, 35_000, 0.7],
  'Thuê địa điểm tổ chức': ['Ngày', 1, 60_000_000, 0.8, [['setup', 'Phòng chờ khách VIP', undefined, undefined, true], ['equipment', 'Máy chiếu và màn chiếu phụ', 'bộ', 1, true]]],
  Teabreak: ['Suất', each, 95_000, 0.76],
  Buffet: ['Suất', each, 450_000, 0.78],
  'Tiệc bàn (set menu)': ['Suất', each, 650_000, 0.78, [['setup', 'Bàn tròn 10 khách, khăn và áo ghế', undefined, undefined, true]]],
  'Đồ uống': ['Suất', each, 90_000, 0.75],
  'Hồ sơ PCCC, an ninh': ['Bộ', 1, 12_000_000, 0.75],
  'Xe đưa đón khách mời': ['Xe', per(40), 7_500_000, 0.8],
  'Lưu trú khách sạn': ['Phòng', per(2), 950_000, 0.82],
  'Key Visual đồng bộ': ['Bộ', 1, 14_000_000, 0.6],
  'Ấn phẩm in ấn': ['Gói', 1, 16_000_000, 0.75],
  'Sân khấu': ['m²', 60, 550_000, 0.75, [['material', 'Khung thép, sàn gỗ phủ thảm'], ['setup', 'Bậc tam cấp và viền đèn LED', undefined, undefined, true]]],
  Backdrop: ['m²', 40, 350_000, 0.72],
  'Cổng chào': ['Bộ', 1, 12_000_000, 0.75],
  'Khu vực check-in': ['Khu', 1, 15_000_000, 0.74],
  'Trang trí hoa tươi, bàn tiệc': ['Gói', 1, 25_000_000, 0.76],
  'Nhà bạt không gian': ['m²', 200, 110_000, 0.78],
  'Vận chuyển, lắp đặt': ['Gói', 1, 15_000_000, 0.8],
  'Hệ thống âm thanh': ['Gói', 1, 28_000_000, 0.76, [['equipment', 'Loa line array', 'loa', 8], ['equipment', 'Micro không dây', 'chiếc', 6]]],
  'Hệ thống ánh sáng': ['Gói', 1, 22_000_000, 0.76, [['equipment', 'Đèn beam', 'chiếc', 12], ['equipment', 'Đèn par LED', 'chiếc', 24]]],
  'Màn hình LED': ['m²', 24, 1_300_000, 0.76, [['equipment', 'Bộ xử lý hình ảnh', 'bộ', 1]]],
  'Pháo điện': ['Bộ', 1, 8_000_000, 0.75],
  'Điều phối viên hiện trường': ['Người', per(80), 1_800_000, 0.75],
  'Lễ tân': ['Người', per(40), 900_000, 0.75],
  'Nhân viên phục vụ tiệc': ['Người', per(20), 550_000, 0.78],
  'Nhân viên y tế': ['Người', 2, 1_200_000, 0.78],
  MC: ['Người', 1, 15_000_000, 0.8],
  'Ca sĩ': ['Người', 1, 45_000_000, 0.82],
  'Ban nhạc': ['Nhóm', 1, 25_000_000, 0.8],
  'Phiên dịch viên': ['Người', 2, 5_000_000, 0.78],
  'Quay phim toàn bộ sự kiện': ['Gói', 1, 14_000_000, 0.75],
  'Chụp ảnh toàn cảnh & khoảnh khắc khách mời': ['Gói', 1, 9_000_000, 0.75],
  'Video tổng kết (recap / highlight)': ['Video', 1, 10_000_000, 0.7],
  'Booking báo chí': ['Gói', 1, 30_000_000, 0.8],
  'Livestream đa nền tảng (Facebook, YouTube, TikTok)': ['Gói', 1, 16_000_000, 0.76],
  'Quay flycam (ngoài trời)': ['Gói', 1, 7_000_000, 0.75],
  'Buổi tổng duyệt trước sự kiện': ['Buổi', 1, 8_000_000, 0.7],
  'Tháo dỡ, hoàn trả mặt bằng': ['Gói', 1, 9_000_000, 0.78],
  // Từng mảng
  'Bộ nhận diện sự kiện (Key Visual)': ['Bộ', 1, 14_000_000, 0.6],
  Standee: ['Chiếc', 10, 450_000, 0.7],
  'Khung backdrop': ['m²', 40, 350_000, 0.72],
  'Gian hàng (booth)': ['Gian', 24, 6_000_000, 0.76, [['setup', 'Vách và trán gian hàng'], ['equipment', 'Đường điện cơ bản', 'đường', 1]]],
  'Loa full': ['Chiếc', 8, 1_200_000, 0.75],
  'Micro không dây / cài áo': ['Chiếc', 6, 500_000, 0.75],
  'Đèn sân khấu (beam, par LED, follow)': ['Gói', 1, 20_000_000, 0.76],
  'Máy phát điện dự phòng': ['Máy', 1, 9_000_000, 0.78],
  'Điều phối viên (coordinator)': ['Người', 3, 1_800_000, 0.75],
  'Lễ tân (PG/PB)': ['Người', 6, 900_000, 0.75],
  'Bảo vệ an ninh': ['Người', 6, 700_000, 0.78],
}
export const AREA_LABEL = {
  concept_plan: 'Lên ý tưởng và kế hoạch', sourcing_booking: 'Tìm kiếm và đặt chỗ', production: 'Sản xuất và thi công',
  staffing: 'Cung cấp nhân sự', media_coverage: 'Truyền thông và quay chụp', onsite_ops: 'Vận hành hiện trường',
  design_build: 'Mảng thiết kế và thi công', equipment: 'Mảng thiết bị sự kiện', personnel: 'Mảng nhân sự',
  venue_catering: 'Mảng địa điểm và ẩm thực', media: 'Mảng truyền thông và quay chụp',
}
const CORE = {
  concept_plan: ['Concept, chủ đề sự kiện', 'Kịch bản chương trình'],
  sourcing_booking: ['Thuê địa điểm tổ chức'],
  production: ['Key Visual đồng bộ', 'Sân khấu', 'Backdrop', 'Hệ thống âm thanh', 'Hệ thống ánh sáng', 'Màn hình LED', 'Vận chuyển, lắp đặt'],
  staffing: ['Điều phối viên hiện trường', 'Lễ tân', 'MC'],
  media_coverage: ['Quay phim toàn bộ sự kiện', 'Chụp ảnh toàn cảnh & khoảnh khắc khách mời'],
  onsite_ops: ['Buổi tổng duyệt trước sự kiện', 'Tháo dỡ, hoàn trả mặt bằng'],
}
/** Trọn gói: phần cốt lõi + hạng mục riêng của sự kiện */
const full = (extra = {}) => ({ scope: 'full', areas: Object.fromEntries(Object.entries(CORE).map(([k, v]) => [k, [...v, ...(extra[k] ?? [])]])) })
const partial = (areas) => ({ scope: 'partial', areas })
/** Đi theo gói cố định: hạng mục và giá lấy từ gói */
const byPackage = (code) => ({ scope: 'full', areas: {}, package: code })

const INDOOR = 'Trực tiếp – trong nhà (hội trường, khách sạn)'
const OUTDOOR = 'Trực tiếp – ngoài trời'
export const KINDS = {
  hoi_nghi: { type: 'Hội nghị - Hội thảo', template: 'HOI_NGHI', hour: 8, hours: 8, format: INDOOR, concept: 'Sang trọng – hiện đại', program: 'Đón khách, check-in; khai mạc; báo cáo chính; giải lao; thảo luận bàn tròn; bế mạc' },
  gala: { type: 'Gala dinner / Tiệc tri ân', template: 'GALA', hour: 18, hours: 4, format: INDOOR, concept: 'Sang trọng – hiện đại', program: 'Đón khách, thảm đỏ; khai tiệc; trao kỷ niệm chương; biểu diễn; bốc thăm may mắn; chụp ảnh lưu niệm' },
  tat_nien: { type: 'Tiệc tất niên / Year End Party', template: 'GALA', hour: 18, hours: 4, format: INDOOR, concept: 'Trẻ trung – năng động', program: 'Đón khách; tổng kết năm; vinh danh cá nhân, tập thể; biểu diễn; bốc thăm may mắn' },
  ky_niem: { type: 'Lễ kỷ niệm thành lập', template: 'GALA', hour: 17, hours: 5, format: INDOOR, concept: 'Truyền thống – văn hóa Việt', program: 'Đón khách; phim tư liệu; phát biểu; vinh danh; tiệc; giao lưu' },
  ra_mat: { type: 'Ra mắt sản phẩm', template: 'RA_MAT', hour: 14, hours: 4, format: INDOOR, concept: 'Công nghệ – tương lai', program: 'Đón khách, báo chí; mở màn; giới thiệu sản phẩm; trải nghiệm; hỏi đáp báo chí' },
  khai_truong: { type: 'Lễ khai trương / Khánh thành', template: 'KHAI_TRUONG', hour: 8, hours: 3, format: OUTDOOR, concept: 'Theo nhận diện thương hiệu', program: 'Đón khách; múa lân; phát biểu; cắt băng; tham quan; tiệc nhẹ' },
  trien_lam: { type: 'Triển lãm - Hội chợ', template: 'TRIEN_LAM', hour: 8, hours: 9, format: INDOOR, concept: 'Thiên nhiên – xanh', program: 'Khai mạc; tham quan gian hàng; hội thảo chuyên đề; trao giải gian hàng đẹp; bế mạc' },
  team: { type: 'Team building', template: 'TEAM_BUILDING', hour: 8, hours: 9, format: OUTDOOR, concept: 'Trẻ trung – năng động', program: 'Tập trung, khởi động; trò chơi đồng đội; ăn trưa; thử thách lớn; trao giải; gala nhẹ' },
}

/** D = ngày tổ chức so với hôm nay. stage: completed | ended | running | paused | staffed | plan_review | new | cancelled */
export const EVENTS = [
  {
    stage: 'completed', D: -166, kind: 'gala', em: 'qlsk', customer: 1, company: 'Công ty CP Bất động sản An Phú', name: 'Gala tri ân đối tác An Phú 2026', guests: 250, location: 'Trung tâm Hội nghị Trống Đồng, Hà Nội',
    objective: 'Tri ân khách hàng; Kết nối đối tác', audience: 'Khách hàng; Đối tác; Khách VIP / lãnh đạo',
    ...full({ sourcing_booking: ['Tiệc bàn (set menu)', 'Đồ uống'], production: ['Trang trí hoa tươi, bàn tiệc'], staffing: ['Ca sĩ', 'Nhân viên phục vụ tiệc'] }), venue: 70_000_000,
    rating: 5, review: 'Sân khấu và âm thanh rất tốt, món ăn ngon, đội ngũ xử lý nhanh mọi yêu cầu trong đêm tiệc.',
    result: 'Đón 243/250 khách. Chương trình đúng kịch bản, kết thúc lúc 22h. Khách hàng đề nghị hợp tác tiếp năm 2027.',
  },
  {
    stage: 'completed', D: -134, kind: 'trien_lam', em: 'qlsk2', customer: 2, company: 'Hiệp hội Nội thất Miền Bắc', name: 'Triển lãm Nội thất Xanh 2026', guests: 500, location: 'Cung Văn hóa Hữu nghị, Hà Nội',
    objective: 'Quảng bá thương hiệu; Kết nối đối tác', audience: 'Công chúng; Đối tác; Báo chí, KOL',
    ...partial({
      design_build: ['Bộ nhận diện sự kiện (Key Visual)', 'Standee', 'Cổng chào', 'Gian hàng (booth)', 'Vận chuyển, lắp đặt', 'Tháo dỡ, hoàn trả mặt bằng'],
      equipment: ['Loa full', 'Micro không dây / cài áo', 'Màn hình LED', 'Máy phát điện dự phòng'], personnel: ['Điều phối viên (coordinator)', 'Lễ tân (PG/PB)', 'Bảo vệ an ninh'],
    }),
    rating: 4, review: 'Gian hàng dựng đẹp và đúng hẹn. Buổi sáng khai mạc khu gửi xe hơi ùn, mong lần sau bố trí thêm người hướng dẫn.',
    result: 'Dựng đủ 24 gian hàng trước giờ khai mạc. Khoảng 620 lượt khách. Cần thêm nhân sự phân luồng bãi xe ở các sự kiện đông khách.',
  },
  {
    stage: 'completed', D: -103, kind: 'team', em: 'qlsk', customer: 3, company: 'Công ty TNHH Dược phẩm Minh Long', name: 'Team building Minh Long – Vững một đội', guests: 100, location: 'Bãi biển Tuần Châu, Hạ Long',
    objective: 'Gắn kết nội bộ', audience: 'Nhân viên nội bộ', scope: 'full',
    areas: {
      concept_plan: ['Concept, chủ đề sự kiện', 'Kịch bản chương trình'], sourcing_booking: ['Thuê địa điểm tổ chức', 'Buffet', 'Xe đưa đón khách mời', 'Lưu trú khách sạn'],
      production: ['Key Visual đồng bộ', 'Backdrop', 'Hệ thống âm thanh', 'Vận chuyển, lắp đặt'], staffing: ['Điều phối viên hiện trường', 'MC', 'Nhân viên y tế'],
      media_coverage: ['Quay phim toàn bộ sự kiện', 'Quay flycam (ngoài trời)', 'Video tổng kết (recap / highlight)'], onsite_ops: ['Buổi tổng duyệt trước sự kiện', 'Tháo dỡ, hoàn trả mặt bằng'],
    },
    overrun: true, // thực chi nhỉnh hơn dự toán, báo cáo phải giải trình
    venue: 35_000_000, rating: 5, review: 'Trò chơi vui, an toàn, cả công ty tham gia nhiệt tình. Video tổng kết dựng rất có hồn.',
    result: 'Đủ 100 người tham gia, không có sự cố y tế. Video tổng kết đã bàn giao sau 3 ngày.',
  },
  {
    stage: 'completed', D: -72, kind: 'ra_mat', em: 'qlsk2', customer: 4, company: 'Công ty CP Xe điện Volta', name: 'Lễ ra mắt xe máy điện Volta S1', guests: 200, location: 'GEM Center, TP. Hồ Chí Minh',
    objective: 'Giới thiệu / ra mắt sản phẩm; Quảng bá thương hiệu', audience: 'Báo chí, KOL; Đối tác; Khách hàng',
    ...full({ concept_plan: ['Kịch bản kỹ thuật'], sourcing_booking: ['Teabreak'], production: ['Khu vực check-in', 'Pháo điện'], media_coverage: ['Booking báo chí', 'Livestream đa nền tảng (Facebook, YouTube, TikTok)'] }), venue: 65_000_000,
    redo: 'Nhờ bổ sung bài học rút ra để dùng cho lễ ra mắt pin sắp tới.',
    rating: 5, review: 'Màn mở màn ấn tượng, báo chí đưa tin tốt. Đội kỹ thuật phối hợp rất chuyên nghiệp.',
    result: '38 cơ quan báo chí, KOL tham dự. Livestream ổn định suốt chương trình. Bàn giao đủ ảnh, video cho hãng.',
  },
  {
    stage: 'completed', D: -43, kind: 'hoi_nghi', em: 'qlsk', customer: 0, company: 'Công ty CP Phần mềm Sora', name: 'Hội thảo Công nghệ Sora 2026', guests: 120, location: 'Khách sạn Pullman Hà Nội',
    objective: 'Chia sẻ chuyên môn; Kết nối đối tác', audience: 'Khách hàng; Đối tác',
    ...full({ sourcing_booking: ['Teabreak'], production: ['Ấn phẩm in ấn'], staffing: ['Phiên dịch viên'] }), venue: 55_000_000,
    rating: 5, review: 'Tổ chức chỉn chu, đúng giờ từng phiên. Chúng tôi sẽ tiếp tục làm hội nghị khách hàng cuối năm với Evora.',
    result: 'Đón 116/120 đại biểu. Các phiên đúng giờ, phiên dịch tốt. Khách đã đặt tiếp hội nghị khách hàng cuối năm.',
  },
  {
    stage: 'completed', D: -16, kind: 'khai_truong', em: 'qlsk2', customer: 6, company: 'Công ty TNHH Gốm Lam', name: 'Khai trương showroom Gốm Lam', guests: 80, location: 'Số 25 Tràng Tiền, Hoàn Kiếm, Hà Nội',
    objective: 'Quảng bá thương hiệu', audience: 'Khách hàng; Đối tác; Báo chí, KOL', ...byPackage('KT-80'),
    rating: 4, review: 'Buổi lễ trang trọng, đúng giờ lành. Hoa tươi đẹp. Phần tiệc nhẹ ra hơi chậm một chút.',
    result: 'Cắt băng đúng giờ. Phần tiệc nhẹ chậm 10 phút do khách đến cùng lúc, lần sau chuẩn bị sẵn hai quầy phục vụ.',
  },
  {
    stage: 'ended', reported: true, D: -9, kind: 'tat_nien', em: 'qlsk2', customer: 3, company: 'Công ty TNHH Dược phẩm Minh Long', name: 'Tất niên Minh Long 2026', guests: 140, location: 'Khách sạn Pan Pacific, Hà Nội',
    objective: 'Gắn kết nội bộ', audience: 'Nhân viên nội bộ',
    ...partial({ venue_catering: ['Thuê địa điểm tổ chức', 'Tiệc bàn (set menu)'], equipment: ['Loa full', 'Màn hình LED'], personnel: ['MC', 'Ban nhạc', 'Lễ tân (PG/PB)'], media: ['Chụp ảnh toàn cảnh & khoảnh khắc khách mời'] }), venue: 40_000_000,
    result: 'Đón 137/140 khách. Chương trình kết thúc đúng 22h, phần vinh danh được khách khen.',
  },
  {
    stage: 'ended', D: -6, kind: 'ky_niem', em: 'qlsk', customer: 7, company: 'Công ty CP Vận tải An Khang', name: 'Lễ kỷ niệm 10 năm An Khang', guests: 180, location: 'Trung tâm tiệc cưới Almaz, Hà Nội',
    objective: 'Gắn kết nội bộ; Quảng bá thương hiệu', audience: 'Nhân viên nội bộ; Đối tác; Khách VIP / lãnh đạo',
    ...full({ sourcing_booking: ['Tiệc bàn (set menu)'], staffing: ['Ban nhạc'], media_coverage: ['Video tổng kết (recap / highlight)'] }), venue: 50_000_000,
  },
  {
    stage: 'running', D: 4, kind: 'tat_nien', em: 'qlsk2', customer: 5, company: 'Công ty CP May mặc Hoàng Gia', name: 'Year End Party Hoàng Gia 2026', guests: 220, location: 'Khách sạn Melia, Hà Nội',
    objective: 'Gắn kết nội bộ', audience: 'Nhân viên nội bộ; Khách VIP / lãnh đạo',
    ...partial({
      venue_catering: ['Thuê địa điểm tổ chức', 'Tiệc bàn (set menu)', 'Đồ uống'], design_build: ['Bộ nhận diện sự kiện (Key Visual)', 'Khung backdrop', 'Sân khấu', 'Vận chuyển, lắp đặt'],
      equipment: ['Loa full', 'Đèn sân khấu (beam, par LED, follow)', 'Màn hình LED'], personnel: ['MC', 'Ban nhạc', 'Lễ tân (PG/PB)'], media: ['Quay phim toàn bộ sự kiện', 'Chụp ảnh toàn cảnh & khoảnh khắc khách mời'],
    }), venue: 60_000_000,
  },
  {
    stage: 'running', main: true, D: 12, kind: 'hoi_nghi', em: 'qlsk', customer: 0, company: 'Công ty CP Phần mềm Sora', name: 'Hội nghị khách hàng Sora 2026', guests: 150, location: 'Khách sạn JW Marriott, Hà Nội',
    objective: 'Tri ân khách hàng; Kết nối đối tác', audience: 'Khách hàng; Đối tác; Khách VIP / lãnh đạo',
    ...full({ concept_plan: ['Dịch vụ gửi thư mời, xác nhận tham dự (RSVP)'], sourcing_booking: ['Teabreak', 'Buffet'], production: ['Khu vực check-in', 'Ấn phẩm in ấn'], media_coverage: ['Livestream đa nền tảng (Facebook, YouTube, TikTok)'] }), venue: 75_000_000,
  },
  {
    stage: 'paused', D: 26, kind: 'ra_mat', em: 'qlsk2', customer: 8, company: 'Công ty TNHH Mỹ phẩm Hoa Sen', name: 'Ra mắt dòng dưỡng da Hoa Sen', guests: 150, location: 'White Palace, TP. Hồ Chí Minh',
    objective: 'Giới thiệu / ra mắt sản phẩm', audience: 'Báo chí, KOL; Khách hàng', ...full({ production: ['Khu vực check-in'] }), venue: 55_000_000,
    reason: 'Khách chờ giấy công bố sản phẩm, đề nghị tạm dừng chuẩn bị đến khi có giấy.',
  },
  {
    stage: 'staffed', D: 38, kind: 'khai_truong', em: 'qlsk', customer: 9, company: 'Công ty CP Cơ khí Tân Việt', name: 'Khánh thành nhà máy Tân Việt', guests: 200, location: 'Khu công nghiệp Quế Võ, Bắc Ninh',
    objective: 'Quảng bá thương hiệu; Kết nối đối tác', audience: 'Đối tác; Khách VIP / lãnh đạo; Báo chí, KOL',
    ...full({ sourcing_booking: ['Hồ sơ PCCC, an ninh', 'Xe đưa đón khách mời'], production: ['Nhà bạt không gian', 'Cổng chào'] }), venue: 20_000_000,
  },
  {
    stage: 'plan_review', D: 45, kind: 'hoi_nghi', em: 'qlsk2', customer: 10, company: 'Công ty CP Y tế số Việt An', name: 'Hội thảo Chuyển đổi số ngành y 2027', guests: 130, location: 'Khách sạn Lotte, Hà Nội',
    objective: 'Chia sẻ chuyên môn', audience: 'Khách hàng; Đối tác', ...full({ sourcing_booking: ['Teabreak'] }), venue: 60_000_000,
  },
  {
    stage: 'new', D: 50, kind: 'trien_lam', em: 'qlsk', customer: 11, company: 'Nhà sách Trăng Non', name: 'Ngày hội Sách thiếu nhi Xuân 2027', guests: 400, location: 'Công viên Thống Nhất, Hà Nội',
    objective: 'Quảng bá thương hiệu', audience: 'Công chúng',
    ...partial({ design_build: ['Bộ nhận diện sự kiện (Key Visual)', 'Cổng chào', 'Gian hàng (booth)', 'Vận chuyển, lắp đặt', 'Tháo dỡ, hoàn trả mặt bằng'], personnel: ['Điều phối viên (coordinator)', 'MC', 'Bảo vệ an ninh'] }),
  },
  {
    stage: 'cancelled', D: 20, kind: 'gala', em: 'qlsk2', customer: 8, company: 'Công ty TNHH Mỹ phẩm Hoa Sen', name: 'Gala đại lý Hoa Sen khu vực phía Nam', guests: 160, location: 'Riverside Palace, TP. Hồ Chí Minh',
    objective: 'Tri ân khách hàng', audience: 'Đối tác', ...full({ sourcing_booking: ['Tiệc bàn (set menu)'] }), venue: 60_000_000,
    reason: 'Khách gộp gala đại lý vào lễ ra mắt sản phẩm, không tổ chức riêng nữa.',
  },
]

/** Hồ sơ chưa thành sự kiện. ago = số ngày trước khách gửi yêu cầu */
export const REQUESTS = [
  { stage: 'closed', ago: 30, D: 25, kind: 'team', customer: 11, guests: 60, location: 'Ba Vì, Hà Nội', budget: 90_000_000, reason: 'Khách hàng không còn nhu cầu tổ chức' },
  {
    stage: 'rejected', ago: 20, D: 12, kind: 'gala', customer: 8, company: 'Công ty TNHH Mỹ phẩm Hoa Sen', name: 'Gala cuối năm Hoa Sen Đà Nẵng', guests: 300, location: 'Đà Nẵng', objective: 'Tri ân khách hàng', audience: 'Đối tác', ...full(),
    reason: 'Ngày tổ chức trùng hai sự kiện đang triển khai nên không đủ đội kỹ thuật tại Đà Nẵng. Khách không đổi được ngày.',
  },
  { stage: 'approved', ago: 8, D: 52, kind: 'ky_niem', customer: 7, company: 'Công ty CP Vận tải An Khang', name: 'Lễ vinh danh tài xế An Khang', guests: 120, location: 'Nhà hát Âu Cơ, Hà Nội', objective: 'Gắn kết nội bộ', audience: 'Nhân viên nội bộ', ...full({ staffing: ['Ban nhạc'] }), venue: 40_000_000 },
  {
    stage: 'revision', ago: 7, D: 48, kind: 'khai_truong', customer: 6, company: 'Công ty TNHH Gốm Lam', name: 'Khai trương showroom Gốm Lam Hải Phòng', guests: 90, location: 'Lê Chân, Hải Phòng', objective: 'Quảng bá thương hiệu', audience: 'Khách hàng; Đối tác',
    ...full({ production: ['Cổng chào'] }), venue: 10_000_000, revisions: [['Màn hình LED', 'Giảm xuống 12 m² cho vừa mặt tiền showroom.'], ['Quay phim toàn bộ sự kiện', 'Bỏ hạng mục này, chỉ cần chụp ảnh.']],
  },
  {
    stage: 'awaiting_customer', ago: 5, D: 35, kind: 'tat_nien', customer: 0, company: 'Công ty CP Phần mềm Sora', name: 'Tất niên nội bộ Sora 2026', guests: 90, location: 'Nhà hàng Sen Tây Hồ, Hà Nội', objective: 'Gắn kết nội bộ', audience: 'Nhân viên nội bộ',
    ...partial({ venue_catering: ['Thuê địa điểm tổ chức', 'Tiệc bàn (set menu)'], equipment: ['Loa full', 'Màn hình LED'], personnel: ['MC', 'Ban nhạc'], media: ['Chụp ảnh toàn cảnh & khoảnh khắc khách mời'] }), venue: 25_000_000,
  },
  { stage: 'awaiting_quotation', ago: 4, D: 62, kind: 'hoi_nghi', customer: 1, company: 'Công ty CP Bất động sản An Phú', name: 'Hội nghị đại lý An Phú 2027', guests: 140, location: 'Khách sạn Grand Plaza, Hà Nội', objective: 'Kết nối đối tác', audience: 'Đối tác', ...full({ sourcing_booking: ['Teabreak', 'Buffet'] }), venue: 60_000_000 },
  { stage: 'accepted', ago: 3, D: 40, kind: 'hoi_nghi', customer: 10, company: 'Công ty CP Y tế số Việt An', name: 'Hội nghị cộng tác viên Việt An', guests: 50, location: 'Khách sạn Super Candle, Hà Nội', objective: 'Chia sẻ chuyên môn', audience: 'Đối tác', ...byPackage('HN-50') },
  { stage: 'consulting', ago: 2.4, D: 58, kind: 'ra_mat', customer: 4, company: 'Công ty CP Xe điện Volta', name: 'Ra mắt pin thế hệ mới Volta', guests: 180, location: 'TP. Hồ Chí Minh', budget: 600_000_000, objective: 'Giới thiệu / ra mắt sản phẩm', audience: 'Báo chí, KOL; Khách hàng', ...full() },
  { stage: 'received', ago: 1.3, D: 55, kind: 'gala', customer: 9, guests: 150, location: 'Bắc Ninh', budget: 350_000_000, special: 'Khu vực riêng cho khách VIP' },
  { stage: 'new', ago: 0.15, D: 60, kind: 'team', customer: 3, guests: 120, location: 'Sầm Sơn, Thanh Hóa', budget: 280_000_000, special: 'Món chay / ăn kiêng; Xe đưa đón' },
  { stage: 'new', ago: 0.06, D: 75, kind: 'khai_truong', customer: 2, guests: 100, location: 'Long Biên, Hà Nội', budget: 150_000_000, special: 'An ninh, bảo vệ' },
]

// ------------------------------------------------------------------ câu chữ công việc
const DESIGN = /thiết kế|key visual|3d|phối cảnh|ấn phẩm|bản vẽ|sơ đồ/i
const WRITING = /kịch bản|lời dẫn|danh sách|kế hoạch|timeline|dự toán|phương án|thống nhất|soạn/i
const SUPPLIED = /ký hợp đồng|đặt |thuê|lắp|dựng|thi công|^in |vận chuyển|nhận|bàn giao|chọn/i
const kindOf = (title) => (DESIGN.test(title) ? 'design' : WRITING.test(title) ? 'writing' : SUPPLIED.test(title) ? 'supplied' : 'onsite')
const pick = (list, n) => list[n % list.length]

export const progressNote = (title, n) => pick({
  design: ['Đã có bản phác thảo đầu, đang chỉnh màu và bố cục theo nhận diện của khách', 'Đã dựng xong bản chính, đang hoàn thiện chi tiết'],
  supplied: ['Đã nhận báo giá của 3 nhà cung cấp, đang so sánh', 'Đã chốt nhà cung cấp, đang hoàn tất giấy tờ và lịch giao'],
  writing: ['Đã xong bản nháp, đang rà lại với nhóm', 'Đã tổng hợp đủ thông tin, đang hoàn thiện bản cuối'],
  onsite: ['Đã phân công xong từng vị trí', 'Đang thực hiện theo checklist'],
}[kindOf(title)], n)

export const resultText = (title, deliverable, n) => {
  const what = deliverable ? `Bàn giao: ${deliverable}. ` : ''
  return what + pick({
    design: ['Khách đã xem và đồng ý bản cuối, file gốc lưu trong thư mục dự án.', 'Đã chỉnh theo góp ý, xuất đủ kích thước cần dùng.'],
    supplied: ['Đã kiểm tra số lượng và chất lượng cùng nhà cung cấp, khớp với báo giá.', 'Hai bên đã ký xác nhận, lịch giao đã gửi cho đội hiện trường.'],
    writing: ['Nội dung đã rà lại với nhóm và cập nhật theo ý kiến của khách.', 'Đã gửi bản cuối cho các bên liên quan.'],
    onsite: ['Thực hiện đúng kế hoạch, không phát sinh sự cố.', 'Hoàn thành đúng giờ, đã ghi lại các điểm cần lưu ý.'],
  }[kindOf(title)], n)
}

/** Nhận xét khi quản lý đánh giá "Đã hoàn thành" */
export const approveNote = (title, n, early) => pick({
  design: ['Thiết kế đúng nhận diện của khách, file đủ kích thước.', 'Bố cục rõ, màu chuẩn. Đạt yêu cầu.', 'Bản cuối đã cập nhật đủ góp ý của khách.'],
  supplied: ['Giấy tờ đầy đủ, số lượng khớp báo giá.', 'Nhà cung cấp phù hợp, chi phí trong dự toán.', 'Đã đối chiếu biên bản, đạt yêu cầu.'],
  writing: ['Nội dung đầy đủ, dễ theo dõi. Đạt.', 'Trình bày rõ, đúng ý khách.', 'Thông tin chính xác, dùng được ngay.'],
  onsite: ['Phối hợp tốt, đúng giờ.', 'Xử lý gọn, khách phản hồi tốt.', 'Làm đúng phân công, đạt yêu cầu.'],
}[kindOf(title)], n) + (early ? ' Hoàn thành trước hạn.' : '')

/** Nội dung cần bổ sung khi quản lý đánh giá "Chưa hoàn thành" */
export const reviseNote = (title, n) => pick({
  design: ['Logo khách hàng chưa đúng tỷ lệ quy định, chỉnh lại rồi gửi bản mới.', 'Thiếu file kích thước dọc cho standee, bổ sung thêm.'],
  supplied: ['Biên bản chưa có chữ ký của nhà cung cấp, bổ sung rồi gửi lại.', 'Chưa ghi rõ giờ giao hàng, thống nhất lại và cập nhật vào biên bản.'],
  writing: ['Thiếu thời lượng cho từng nội dung, bổ sung rồi gửi lại.', 'Chưa ghi người phụ trách ở từng mục, cập nhật thêm.'],
  onsite: ['Thiếu ảnh hiện trường, chụp bổ sung rồi gửi lại.', 'Báo cáo chưa ghi các điểm phát sinh, bổ sung thêm.'],
}[kindOf(title)], n)

/** Kết quả công bố cho khách: có gì, bao nhiêu, ở đâu. Không nói cách làm, nhà cung cấp hay chi phí */
export const SHARED_FILE = /visual|nhận diện|ấn phẩm|concept|kịch bản chương trình|ảnh|phim|video/i
export const outputText = (item, line) => {
  const size = line && line.quantity > 1 ? ` ${Number(line.quantity).toLocaleString('vi-VN')} ${line.unit.toLowerCase()}` : ''
  const found = [
    [/concept/i, 'Concept đã thống nhất với quý khách, áp dụng cho toàn bộ thiết kế.'], [/kịch bản/i, 'Bản kịch bản cuối theo góp ý của quý khách, có thời lượng từng phần.'],
    [/visual|nhận diện/i, 'Bộ nhận diện đã duyệt, đủ kích thước cho màn hình, backdrop và ấn phẩm.'], [/ấn phẩm|standee/i, `Đã in${size} đúng mẫu duyệt.`], [/thư mời/i, 'Thư mời đã gửi, có danh sách khách xác nhận.'],
    [/địa điểm/i, 'Địa điểm đã nhận bàn giao đúng giờ, đủ phòng và tiện ích theo hợp đồng.'], [/tiệc bàn|buffet|teabreak|uống/i, `Đã chốt${size}, thực đơn theo lựa chọn của quý khách.`],
    [/led/i, `Màn hình LED${size} đã lắp, chạy thử nội dung trình chiếu.`], [/âm thanh|loa|micro/i, 'Hệ thống âm thanh đã lắp và thử tại địa điểm.'], [/ánh sáng|đèn/i, 'Hệ thống ánh sáng đã lắp và thử theo kịch bản.'],
    [/sân khấu|backdrop|cổng|gian hàng|nhà bạt|check-in/i, `${item}${size} đã dựng xong theo bản vẽ duyệt.`], [/^mc$|ca sĩ|ban nhạc|phiên dịch/i, 'Đã xác nhận lịch, có mặt tại buổi tổng duyệt.'],
    [/điều phối|lễ tân|phục vụ|bảo vệ|y tế/i, `Đã bố trí${size || ' đủ người'} theo vị trí, đồng phục thống nhất.`], [/quay|ảnh|video|livestream/i, 'Đã bàn giao đủ sản phẩm qua đường dẫn tải về.'],
    [/báo chí/i, 'Đã gửi thư mời và nhận xác nhận của các cơ quan báo chí.'], [/tổng duyệt/i, 'Đã tổng duyệt toàn bộ chương trình cùng các bên.'], [/tháo dỡ/i, 'Đã hoàn trả mặt bằng, ký biên bản với địa điểm.'],
  ].find(([re]) => re.test(item))
  return found ? found[1] : `${item}${size} đã hoàn thành đúng báo giá.`
}

/** Báo cáo tổng kết quản lý sự kiện điền; số liệu lấy từ chính sự kiện */
export function reportText(e, { redone, behind, estimate, actual, lines }) {
  const vnd = (v) => `${Math.abs(v).toLocaleString('vi-VN')} đ`
  const list = (names) => names.slice(0, 3).map((n) => `"${n}"`).join(', ') + (names.length > 3 ? ` và ${names.length - 3} việc khác` : '')
  const over = lines.filter((l) => l.actual > l.estimated).sort((a, b) => b.actual - b.estimated - (a.actual - a.estimated))[0]
  const indoor = KINDS[e.kind].format === INDOOR
  return {
    result_summary: e.result,
    done_well: indoor ? 'Đội kỹ thuật có mặt trước 4 giờ, tổng duyệt đủ các phần. Đón khách theo khu vực nên không ùn ở cửa.' : 'Khảo sát địa điểm hai lần nên lắp dựng ngoài trời đúng giờ. Có phương án mưa và máy phát dự phòng.',
    not_as_expected: [redone.length && `${redone.length} việc phải bổ sung sau khi quản lý kiểm tra: ${list(redone)}.`, behind.length && `Trễ hạn: ${list(behind)}; đã bù tiến độ, không ảnh hưởng ngày tổ chức.`].filter(Boolean).join(' ') || 'Không có hạng mục nào phải làm lại hay trễ hạn.',
    cost_note: `Thực chi ${vnd(actual)}, ${actual > estimate ? `vượt ${vnd(actual - estimate)} so với` : `thấp hơn ${vnd(estimate - actual)} so với`} dự toán.${over ? ` Vượt nhiều nhất là ${over.name} (${vnd(over.actual - over.estimated)}), do đơn giá tăng vào mùa cao điểm.` : ''}`,
    lessons: e.kind === 'ra_mat' ? 'Chốt danh sách báo chí trước 7 ngày. Đặt nhà cung cấp dự phòng cho màn hình LED.' : 'Yêu cầu nhà cung cấp gửi biên bản có chữ ký ngay khi giao. Chốt số khách trước 7 ngày.',
    customer_summary: `Evora cảm ơn ${e.company} đã tin tưởng. ${e.name} đã diễn ra trọn vẹn, các hạng mục trong hợp đồng được bàn giao đầy đủ.`,
    customer_recommendation: 'Lần tới, quý khách chốt danh sách khách mời sớm hơn một tuần để chúng tôi chuẩn bị chỗ ngồi và suất ăn sát hơn.',
  }
}

/** Khách góp ý trong công việc đang làm → Quản lý sự kiện trả lời */
export const COMMENTS = [
  [/key visual|nhận diện/i, 'Nhờ đội ngũ dùng tông xanh đậm theo logo mới của công ty, bản cũ đang hơi nhạt.', 'Dạ vâng, bên em đổi sang mã màu theo logo mới và gửi lại bản xem trước trong ngày mai ạ.'],
  [/sân khấu|backdrop|cổng chào|gian hàng/i, 'Có thể chừa khoảng trống bên trái để đặt bục trao giải không?', 'Được ạ. Bên em đã báo đội thi công chừa 2 m bên trái, không phát sinh chi phí.'],
  [/kịch bản|lời dẫn/i, 'Phần phát biểu của Giám đốc bên tôi khoảng 7 phút, nhờ điều chỉnh lại thời lượng.', 'Dạ, kịch bản đã cập nhật phần phát biểu thành 7 phút, các phần sau lùi tương ứng ạ.'],
  [/thực đơn|set menu|buffet|teabreak/i, 'Đoàn có khoảng 8 khách ăn chay, nhờ chuẩn bị riêng giúp.', 'Dạ, bên em đã đặt 8 suất chay và sẽ đánh dấu vị trí ngồi cho đội phục vụ ạ.'],
  [/thư mời|danh sách khách/i, 'Danh sách khách có thay đổi 5 người, tôi gửi qua email chiều nay nhé.', 'Dạ vâng, nhận được danh sách mới bên em cập nhật và gửi lại thư mời ngay ạ.'],
]

/** Vấn đề nhân viên báo khi làm → cách xử lý */
export const ISSUES = [
  [/led|âm thanh|ánh sáng|đèn|loa/i, 'Nhà cung cấp báo thiếu thiết bị so với đơn đặt', 'Kho của nhà cung cấp trùng lịch', 'Thuê bù từ nhà cung cấp dự phòng, đã có giấy xác nhận giao hàng.'],
  [/sân khấu|backdrop|gian hàng/i, 'Địa điểm chỉ cho đưa vật tư vào sau 20h', 'Ban ngày có đoàn khách khác', 'Xếp lại ca lắp dựng buổi tối, tăng 4 thợ để kịp tiến độ.'],
  [/ mc|ca sĩ|ban nhạc/i, 'Nghệ sĩ đề nghị đổi giờ tổng duyệt', 'Trùng lịch diễn buổi chiều', 'Dời giờ tổng duyệt sang sáng, đã báo các bên.'],
]
export const SUPPLIERS = [
  [/địa điểm|khách sạn|lưu trú/i, 'Đơn vị cho thuê địa điểm'], [/tiệc|buffet|teabreak|uống/i, 'Công ty Ẩm thực Hương Việt'],
  [/âm thanh|ánh sáng|led|loa|đèn|micro|pháo|phát điện/i, 'Công ty Thiết bị Sự kiện Ánh Dương'],
  [/sân khấu|backdrop|cổng|gian hàng|nhà bạt|lắp đặt|tháo dỡ|check-in/i, 'Xưởng thi công Mộc An'], [/quay|ảnh|video|livestream|báo chí/i, 'Nhóm truyền thông Khung Hình'],
  [/ấn phẩm|visual|quà|standee/i, 'Công ty In Sao Mai'], [/xe /i, 'Công ty Vận tải Đại Lộ'], [/./, 'Công ty Nhân sự Sự kiện Kết Nối'],
]
export const CHECKLISTS = [['Liên hệ nhà cung cấp', 'Kiểm tra mẫu thực tế', 'Chốt lịch giao'], ['Lên bản nháp', 'Gửi nhóm góp ý', 'Cập nhật bản cuối'], ['Khảo sát hiện trường', 'Lên sơ đồ bố trí', 'Chạy thử']]
