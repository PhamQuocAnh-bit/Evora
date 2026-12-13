// Hồ sơ sự kiện – mục 2 "Loại hình yêu cầu" và mục 4 "Chi tiết sự kiện" (theo danh mục chủ đồ án cung cấp 05/12/2026).
// Khóa (key) khớp với máy chủ (FULL_SUPPORT_PARTS / PARTIAL_SUPPORT_AREAS trong Event Service). Mỗi phần có 3 nhóm hạng mục;
// hạng mục đã chọn lưu phẳng theo phần (area_details[key] = [...]), nhóm cuối cho phép nhập thêm mục "Khác".

export type RequestScope = 'full' | 'partial'
export interface SupportGroup { title: string; items: string[] }
export interface SupportPart { key: string; label: string; groups: SupportGroup[] }

export const SUPPORT_SCOPES: Record<RequestScope, { label: string; hint: string; parts: SupportPart[] }> = {
  full: {
    label: 'Hỗ trợ trọn gói',
    hint: 'Công ty lo trọn từ ý tưởng, đặt chỗ, sản xuất đến vận hành hiện trường',
    parts: [
      { key: 'concept_plan', label: 'Lên ý tưởng và kế hoạch', groups: [
        { title: 'Khảo sát & concept', items: ['Khảo sát nhu cầu (brief)', 'Tư vấn concept sáng tạo', 'Thông điệp & định hướng trải nghiệm khách mời'] },
        { title: 'Kế hoạch & ngân sách', items: ['Kế hoạch tổng thể (master plan)', 'Timeline tiến độ chuẩn bị', 'Dự toán ngân sách chi tiết'] },
        { title: 'Bộ kịch bản', items: ['Kịch bản chương trình', 'Kịch bản MC', 'Kịch bản kỹ thuật', 'Phương án dự phòng rủi ro (thời tiết, kỹ thuật, y tế)'] },
      ] },
      { key: 'sourcing_booking', label: 'Tìm kiếm và đặt chỗ', groups: [
        { title: 'Địa điểm', items: ['Đề xuất & khảo sát thực tế địa điểm', 'Đàm phán thuê địa điểm (khách sạn, trung tâm hội nghị, resort, ngoài trời)', 'Sơ đồ mặt bằng (floorplan)'] },
        { title: 'Tiệc & ẩm thực', items: ['Teabreak', 'Finger food', 'Buffet', 'Gala dinner', 'Kiểm tra chất lượng thực đơn'] },
        { title: 'Thủ tục & di chuyển', items: ['Giấy phép tổ chức biểu diễn', 'Giấy phép treo băng rôn / phướn', 'Hồ sơ PCCC, an ninh', 'Đặt vé di chuyển / lưu trú khách VIP'] },
      ] },
      { key: 'production', label: 'Sản xuất và thi công', groups: [
        { title: 'Thiết kế', items: ['Key Visual đồng bộ', 'Phối cảnh 3D không gian', 'Ấn phẩm in ấn / quà tặng'] },
        { title: 'Gia công & lắp đặt', items: ['Sân khấu, backdrop, cổng chào', 'Khu vực check-in', 'Âm thanh – ánh sáng – màn LED', 'Hiệu ứng'] },
        { title: 'Giám sát & hoàn trả', items: ['Giám sát chất lượng thi công', 'Đảm bảo an toàn kỹ thuật', 'Tháo dỡ, hoàn trả mặt bằng'] },
      ] },
      { key: 'staffing', label: 'Cung cấp nhân sự', groups: [
        { title: 'Quản lý & kỹ thuật', items: ['Quản lý dự án (Project Manager)', 'Đạo diễn sự kiện', 'Điều phối viên hiện trường', 'Kỹ thuật viên chuyên trách'] },
        { title: 'Nhân sự vận hành', items: ['Lễ tân', 'Đội ngũ check-in', 'Bảo vệ', 'Vệ sinh', 'Hậu cần'] },
        { title: 'Nhân sự biểu diễn', items: ['MC', 'Ca sĩ', 'Nhóm nhảy', 'Diễn giả', 'Khách mời đặc biệt'] },
      ] },
      { key: 'onsite_ops', label: 'Vận hành hiện trường', groups: [
        { title: 'Tổng duyệt', items: ['Tổng duyệt âm thanh, ánh sáng, hình ảnh', 'Chạy khớp kịch bản với MC, diễn giả, nghệ sĩ'] },
        { title: 'Đón tiếp & phục vụ', items: ['Đón tiếp, check-in khách mời', 'Phân luồng di chuyển', 'Phục vụ tiệc', 'Trao quà tặng'] },
        { title: 'Giám sát & tổng kết', items: ['Giám sát tiến độ từng phút (show calling)', 'Xử lý sự cố tức thời', 'Nghiệm thu, bàn giao báo cáo tổng kết'] },
      ] },
    ],
  },
  partial: {
    label: 'Hỗ trợ từng mảng',
    hint: 'Khách tự tổ chức, chỉ cần công ty hỗ trợ một số mảng',
    parts: [
      { key: 'design_build', label: 'Mảng thiết kế và thi công', groups: [
        { title: 'Nhận diện & ấn phẩm', items: ['Bộ nhận diện sự kiện (Key Visual)', 'Thiệp mời', 'Standee', 'Banner', 'Hashtag cầm tay', 'Thẻ đeo đại biểu', 'Quà tặng'] },
        { title: 'Bản vẽ thiết kế', items: ['Bản vẽ kỹ thuật 2D', 'Phối cảnh 3D sân khấu', 'Phối cảnh 3D khu đón khách', 'Phối cảnh 3D photobooth', 'Phối cảnh 3D khu trải nghiệm'] },
        { title: 'Gia công & lắp đặt', items: ['Khung backdrop', 'Cổng chào', 'Sân khấu', 'Bục phát biểu', 'Gian hàng (booth)', 'Tiểu cảnh trang trí'] },
      ] },
      { key: 'equipment', label: 'Mảng thiết bị sự kiện', groups: [
        { title: 'Hệ thống âm thanh', items: ['Loa full', 'Loa sub', 'Loa monitor', 'Bàn mixer', 'Micro không dây / cài áo'] },
        { title: 'Ánh sáng & trình chiếu', items: ['Đèn sân khấu (beam, par LED, follow)', 'Màn hình LED', 'Máy chiếu', 'Màn chiếu', 'Bộ xử lý hình ảnh'] },
        { title: 'Phụ trợ & hiệu ứng', items: ['Bàn ghế khách mời', 'Nhà bạt không gian', 'Dù che', 'Quạt công nghiệp / điều hòa di động', 'Máy khói lạnh', 'Pháo điện', 'Kim tuyến', 'Thiết bị đường truyền livestream'] },
      ] },
      { key: 'personnel', label: 'Mảng nhân sự', groups: [
        { title: 'Điều phối & kỹ thuật', items: ['Đạo diễn sân khấu', 'Điều phối viên (coordinator)', 'Kỹ thuật viên âm thanh – ánh sáng – màn LED'] },
        { title: 'Đón tiếp & hậu cần', items: ['Lễ tân (PG/PB)', 'Đội ngũ check-in', 'Nhân sự chạy việc (runner)', 'Bảo vệ an ninh', 'Nhân viên y tế'] },
        { title: 'Biểu diễn & chuyên môn', items: ['MC', 'Ca sĩ', 'Vũ đoàn', 'Ban nhạc', 'DJ', 'Diễn giả (speaker)', 'KOL / KOC'] },
      ] },
      { key: 'concept_script', label: 'Mảng ý tưởng và kịch bản', groups: [
        { title: 'Chủ đề & thông điệp', items: ['Chủ đề (concept / theme)', 'Thông điệp chủ đạo (key message)', 'Câu chuyện xuyên suốt chương trình'] },
        { title: 'Kịch bản & timeline', items: ['Kịch bản tổng thể (master script)', 'Timeline chi tiết từng phút', 'Kịch bản kỹ thuật (cue-to-cue âm thanh, ánh sáng, màn hình)'] },
        { title: 'Lời dẫn & tiết mục', items: ['Lời dẫn chi tiết cho MC', 'Bài phát biểu cho lãnh đạo', 'Kịch bản tiết mục nghệ thuật / hoạt động tương tác'] },
      ] },
      { key: 'media', label: 'Mảng truyền thông và quay chụp', groups: [
        { title: 'Quay phim & chụp ảnh', items: ['Quay phim toàn bộ sự kiện', 'Chụp ảnh toàn cảnh & khoảnh khắc khách mời', 'Quay flycam (ngoài trời)'] },
        { title: 'Hậu kỳ', items: ['Video tổng kết (recap / highlight)', 'Chỉnh sửa ảnh lấy ngay (fast-edit)'] },
        { title: 'Truyền thông', items: ['Booking báo chí', 'Đăng bài PR', 'Chạy quảng cáo thu hút tham dự', 'Livestream đa nền tảng (Facebook, YouTube, TikTok)'] },
      ] },
    ],
  },
}

export const allItems = (part: SupportPart) => part.groups.flatMap((g) => g.items)

/** Hỗ trợ trọn gói: mặc định chọn hết 5 phần và mọi hạng mục của từng phần (bỏ tích được) */
export const fullSelection = () => ({
  support_areas: SUPPORT_SCOPES.full.parts.map((p) => p.key),
  area_details: Object.fromEntries(SUPPORT_SCOPES.full.parts.map((p) => [p.key, allItems(p)])),
})

export const partOf = (scope: string | undefined, key: string) => (scope === 'full' || scope === 'partial' ? SUPPORT_SCOPES[scope].parts.find((p) => p.key === key) : undefined)

/**
 * Báo giá lập theo hồ sơ (06/12/2026): mỗi phần khách chọn = 1 mục (category) của báo giá, mỗi hạng mục = 1 dòng báo giá.
 * Phần chưa chọn hạng mục nào ⇒ 1 dòng mang tên phần. Kế hoạch dựng từ báo giá nên Phần = Mục = Giai đoạn, Hạng mục = Công việc.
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
