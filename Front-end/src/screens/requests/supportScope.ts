// Hồ sơ sự kiện – mục 3 "Loại hình yêu cầu" và mục 4 "Chi tiết sự kiện" (danh mục chủ đồ án cung cấp 05/12/2026, rà soát lại 14/12/2026).
// Khóa (key) khớp với máy chủ (FULL_SUPPORT_PARTS / PARTIAL_SUPPORT_AREAS trong Event Service).
// Hạng mục = thứ công ty cung cấp / giải pháp cho sự kiện, lưu phẳng theo phần (area_details[key] = [...]); mỗi hạng mục = 1 dòng báo giá.
// Công việc phải làm để cung cấp từng hạng mục KHÔNG nằm ở đây: máy chủ suy ra khi lập kế hoạch (Event Service: domain/work_rules.txt).

export type RequestScope = 'full' | 'partial'
export interface SupportGroup { title: string; items: string[] }
export interface SupportPart {
  key: string; label: string; groups: SupportGroup[]
  /** Hạng mục tích sẵn khi chọn phần này (chỉ trọn gói) – phần lớn sự kiện đều cần; còn lại hỏi khách rồi chọn */
  core?: string[]
}

const VENUE_GROUPS: SupportGroup[] = [
  { title: 'Địa điểm', items: ['Thuê địa điểm tổ chức', 'Sơ đồ mặt bằng (floorplan)'] },
  { title: 'Tiệc & ẩm thực', items: ['Teabreak', 'Finger food', 'Buffet', 'Tiệc bàn (set menu)', 'Đồ uống'] },
  { title: 'Thủ tục & di chuyển', items: ['Giấy phép tổ chức biểu diễn', 'Giấy phép treo băng rôn / phướn', 'Hồ sơ PCCC, an ninh', 'Xe đưa đón khách mời', 'Vé máy bay, tàu xe cho khách mời', 'Lưu trú khách sạn'] },
]
const MEDIA_GROUPS: SupportGroup[] = [
  { title: 'Quay phim & chụp ảnh', items: ['Quay phim toàn bộ sự kiện', 'Chụp ảnh toàn cảnh & khoảnh khắc khách mời', 'Quay flycam (ngoài trời)'] },
  { title: 'Hậu kỳ', items: ['Video tổng kết (recap / highlight)', 'Chỉnh sửa ảnh lấy ngay (fast-edit)'] },
  { title: 'Truyền thông', items: ['Booking báo chí', 'Đăng bài PR', 'Chạy quảng cáo thu hút tham dự', 'Livestream đa nền tảng (Facebook, YouTube, TikTok)'] },
]

export const SUPPORT_SCOPES: Record<RequestScope, { label: string; hint: string; parts: SupportPart[] }> = {
  full: {
    label: 'Hỗ trợ trọn gói',
    hint: 'Công ty lo trọn từ ý tưởng, đặt chỗ, sản xuất đến vận hành hiện trường',
    parts: [
      { key: 'concept_plan', label: 'Lên ý tưởng và kế hoạch', groups: [
        { title: 'Concept & thông điệp', items: ['Concept, chủ đề sự kiện', 'Thông điệp & định hướng trải nghiệm khách mời'] },
        { title: 'Bộ kịch bản', items: ['Kịch bản chương trình', 'Kịch bản MC', 'Kịch bản kỹ thuật'] },
        { title: 'Khách mời', items: ['Quản lý danh sách khách mời', 'Dịch vụ gửi thư mời, xác nhận tham dự (RSVP)'] },
      ], core: ['Concept, chủ đề sự kiện', 'Kịch bản chương trình'] },
      { key: 'sourcing_booking', label: 'Tìm kiếm và đặt chỗ', groups: VENUE_GROUPS, core: ['Thuê địa điểm tổ chức'] },
      { key: 'production', label: 'Sản xuất và thi công', groups: [
        { title: 'Thiết kế & ấn phẩm', items: ['Key Visual đồng bộ', 'Phối cảnh 3D không gian', 'Ấn phẩm in ấn', 'Quà tặng khách mời'] },
        { title: 'Sân khấu & không gian', items: ['Sân khấu', 'Backdrop', 'Cổng chào', 'Khu vực check-in', 'Trang trí hoa tươi, bàn tiệc', 'Bàn ghế khách mời', 'Nhà bạt không gian', 'Vận chuyển, lắp đặt'] },
        { title: 'Kỹ thuật & hiệu ứng', items: ['Hệ thống âm thanh', 'Hệ thống ánh sáng', 'Màn hình LED', 'Máy phát điện dự phòng', 'Cabin và tai nghe phiên dịch', 'Máy khói lạnh', 'Pháo điện', 'Kim tuyến'] },
      ], core: ['Key Visual đồng bộ', 'Phối cảnh 3D không gian', 'Sân khấu', 'Backdrop', 'Khu vực check-in', 'Vận chuyển, lắp đặt', 'Hệ thống âm thanh', 'Hệ thống ánh sáng', 'Màn hình LED'] },
      { key: 'staffing', label: 'Cung cấp nhân sự', groups: [
        { title: 'Điều hành & kỹ thuật', items: ['Đạo diễn sự kiện', 'Điều phối viên hiện trường', 'Kỹ thuật viên chuyên trách'] },
        { title: 'Đón tiếp & phục vụ', items: ['Lễ tân', 'Đội ngũ check-in', 'Nhân viên phục vụ tiệc', 'Bảo vệ', 'Nhân viên y tế', 'Vệ sinh', 'Hậu cần'] },
        { title: 'Dẫn chương trình & biểu diễn', items: ['MC', 'Phiên dịch viên', 'Ca sĩ', 'Ban nhạc', 'Nhóm nhảy', 'Diễn giả', 'Khách mời đặc biệt'] },
      ], core: ['Điều phối viên hiện trường', 'Lễ tân', 'MC'] },
      { key: 'media_coverage', label: 'Truyền thông và quay chụp', groups: MEDIA_GROUPS, core: ['Quay phim toàn bộ sự kiện', 'Chụp ảnh toàn cảnh & khoảnh khắc khách mời'] },
      { key: 'onsite_ops', label: 'Vận hành hiện trường', groups: [
        { title: 'Tổng duyệt', items: ['Buổi tổng duyệt trước sự kiện'] },
        { title: 'Điều hành', items: ['Điều hành chương trình tại chỗ (show calling)', 'Điều phối giao thông, bãi đỗ xe'] },
        { title: 'Kết thúc', items: ['Tháo dỡ, hoàn trả mặt bằng'] },
      ], core: ['Buổi tổng duyệt trước sự kiện', 'Điều hành chương trình tại chỗ (show calling)', 'Tháo dỡ, hoàn trả mặt bằng'] },
    ],
  },
  partial: {
    label: 'Hỗ trợ từng mảng',
    hint: 'Khách tự tổ chức, chỉ cần công ty hỗ trợ một số mảng',
    parts: [
      { key: 'design_build', label: 'Mảng thiết kế và thi công', groups: [
        { title: 'Nhận diện & ấn phẩm', items: ['Bộ nhận diện sự kiện (Key Visual)', 'Thiệp mời', 'Standee', 'Banner', 'Hashtag cầm tay', 'Thẻ đeo đại biểu', 'Quà tặng'] },
        { title: 'Bản vẽ thiết kế', items: ['Bản vẽ kỹ thuật 2D', 'Phối cảnh 3D sân khấu', 'Phối cảnh 3D khu đón khách', 'Phối cảnh 3D photobooth', 'Phối cảnh 3D khu trải nghiệm'] },
        { title: 'Gia công & lắp đặt', items: ['Khung backdrop', 'Cổng chào', 'Sân khấu', 'Bục phát biểu', 'Gian hàng (booth)', 'Tiểu cảnh trang trí', 'Vận chuyển, lắp đặt', 'Tháo dỡ, hoàn trả mặt bằng'] },
      ] },
      { key: 'equipment', label: 'Mảng thiết bị sự kiện', groups: [
        { title: 'Hệ thống âm thanh', items: ['Loa full', 'Loa sub', 'Loa monitor', 'Bàn mixer', 'Micro không dây / cài áo'] },
        { title: 'Ánh sáng & trình chiếu', items: ['Đèn sân khấu (beam, par LED, follow)', 'Màn hình LED', 'Máy chiếu', 'Màn chiếu', 'Bộ xử lý hình ảnh'] },
        { title: 'Phụ trợ & hiệu ứng', items: ['Bàn ghế khách mời', 'Nhà bạt không gian', 'Dù che', 'Quạt công nghiệp / điều hòa di động', 'Máy phát điện dự phòng', 'Cabin và tai nghe phiên dịch', 'Máy khói lạnh', 'Pháo điện', 'Kim tuyến', 'Thiết bị đường truyền livestream'] },
      ] },
      { key: 'personnel', label: 'Mảng nhân sự', groups: [
        { title: 'Điều phối & kỹ thuật', items: ['Đạo diễn sân khấu', 'Điều phối viên (coordinator)', 'Kỹ thuật viên âm thanh – ánh sáng – màn LED'] },
        { title: 'Đón tiếp & hậu cần', items: ['Lễ tân (PG/PB)', 'Đội ngũ check-in', 'Nhân viên phục vụ tiệc', 'Nhân sự chạy việc (runner)', 'Bảo vệ an ninh', 'Nhân viên y tế', 'Vệ sinh'] },
        { title: 'Biểu diễn & chuyên môn', items: ['MC', 'Phiên dịch viên', 'Ca sĩ', 'Vũ đoàn', 'Ban nhạc', 'DJ', 'Diễn giả (speaker)', 'KOL / KOC'] },
      ] },
      { key: 'concept_script', label: 'Mảng ý tưởng và kịch bản', groups: [
        { title: 'Chủ đề & thông điệp', items: ['Chủ đề (concept / theme)', 'Thông điệp chủ đạo (key message)', 'Câu chuyện xuyên suốt chương trình'] },
        { title: 'Kịch bản & timeline', items: ['Kịch bản tổng thể (master script)', 'Timeline chi tiết từng phút', 'Kịch bản kỹ thuật (cue-to-cue âm thanh, ánh sáng, màn hình)'] },
        { title: 'Lời dẫn & tiết mục', items: ['Lời dẫn chi tiết cho MC', 'Bài phát biểu cho lãnh đạo', 'Kịch bản tiết mục nghệ thuật / hoạt động tương tác'] },
      ] },
      { key: 'venue_catering', label: 'Mảng địa điểm và ẩm thực', groups: VENUE_GROUPS },
      { key: 'media', label: 'Mảng truyền thông và quay chụp', groups: MEDIA_GROUPS },
    ],
  },
}

/** Hỗ trợ trọn gói: chọn sẵn mọi phần, mỗi phần chỉ tích các hạng mục cốt lõi */
export const fullSelection = () => ({
  support_areas: SUPPORT_SCOPES.full.parts.map((p) => p.key),
  area_details: Object.fromEntries(SUPPORT_SCOPES.full.parts.map((p) => [p.key, p.core ?? []])),
})

export const partOf = (scope: string | undefined, key: string) => (scope === 'full' || scope === 'partial' ? SUPPORT_SCOPES[scope].parts.find((p) => p.key === key) : undefined)

type Placement = [part: string, item: string]
/** Yêu cầu đặc biệt khách tích lúc gửi form nhưng thực chất là dịch vụ tính tiền → hạng mục tương ứng trong mục 4 */
const SERVICE_REQUESTS: { request: string; match: RegExp; full: Placement[]; partial: Placement[] }[] = [
  { request: 'Phiên dịch / cabin dịch', match: /phiên dịch|cabin/i, full: [['staffing', 'Phiên dịch viên']], partial: [['personnel', 'Phiên dịch viên']] },
  { request: 'Livestream', match: /livestream/i, full: [['media_coverage', 'Livestream đa nền tảng (Facebook, YouTube, TikTok)']], partial: [['media', 'Livestream đa nền tảng (Facebook, YouTube, TikTok)']] },
  { request: 'Chụp ảnh, quay phim', match: /chụp ảnh|quay phim/i,
    full: [['media_coverage', 'Quay phim toàn bộ sự kiện'], ['media_coverage', 'Chụp ảnh toàn cảnh & khoảnh khắc khách mời']],
    partial: [['media', 'Quay phim toàn bộ sự kiện'], ['media', 'Chụp ảnh toàn cảnh & khoảnh khắc khách mời']] },
  { request: 'Xe đưa đón', match: /xe đưa đón|đặt vé di chuyển/i, full: [['sourcing_booking', 'Xe đưa đón khách mời']], partial: [['venue_catering', 'Xe đưa đón khách mời']] },
  { request: 'Lưu trú khách sạn', match: /lưu trú/i, full: [['sourcing_booking', 'Lưu trú khách sạn']], partial: [['venue_catering', 'Lưu trú khách sạn']] },
  { request: 'Quà tặng khách mời', match: /quà tặng/i, full: [['production', 'Quà tặng khách mời']], partial: [['design_build', 'Quà tặng']] },
  { request: 'An ninh, bảo vệ', match: /bảo vệ/i, full: [['staffing', 'Bảo vệ']], partial: [['personnel', 'Bảo vệ an ninh']] },
]
/** Dịch vụ khách đã yêu cầu mà chưa có hạng mục nào được chọn ⇒ sẽ thiếu trong báo giá */
export function missingServices(scope: string | undefined, special: string[], areas: string[], details: Record<string, string[]>): { request: string; items: Placement[] }[] {
  if (scope !== 'full' && scope !== 'partial') return []
  const chosen = areas.flatMap((a) => details[a] ?? [])
  return SERVICE_REQUESTS.filter((s) => special.includes(s.request) && !chosen.some((item) => s.match.test(item))).map((s) => ({ request: s.request, items: s[scope] }))
}

/**
 * Báo giá lập theo hồ sơ (06/12/2026): mỗi phần khách chọn = 1 mục (category) của báo giá, mỗi hạng mục = 1 dòng báo giá.
 * Phần chưa chọn hạng mục nào ⇒ 1 dòng mang tên phần. Kế hoạch dựng từ báo giá: Phần = Mục = Giai đoạn, mỗi hạng mục được chia thành các việc phải làm.
 */
export function dossierQuoteLines(scope: string | null | undefined, areas: string[], details: Record<string, string[]>): { category: string; name: string }[] {
  return areas.flatMap((key) => {
    const label = partOf(scope ?? undefined, key)?.label ?? key
    const items = details[key]?.filter((i) => i.trim()) ?? []
    return (items.length ? items : [label]).map((name) => ({ category: label, name }))
  })
}

/** Danh sách dịch vụ khách cần (service_groups) = mọi hạng mục đã chọn; chưa chọn hạng mục nào thì dùng tên các phần */
export function servicesFrom(scope: string | undefined, areas: string[], details: Record<string, string[]>): string[] {
  const items = [...new Set(areas.flatMap((a) => details[a] ?? []))]
  return items.length ? items : areas.map((a) => partOf(scope, a)?.label ?? a)
}
