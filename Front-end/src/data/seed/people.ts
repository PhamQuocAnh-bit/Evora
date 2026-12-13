import type { Customer, User } from '../../types/models'
import { d } from './helpers'

export const users: User[] = [
  { id: 'u_admin', role: 'ADMIN', full_name: 'Nguyễn Văn An', email: 'admin@evora.vn', phone: '0901000001', status: 'ACTIVE', title: 'Quản trị hệ thống', created_at: d(-200) },
  { id: 'u_cskh1', role: 'CSKH', full_name: 'Trần Thu Hà', email: 'ha.tran@evora.vn', phone: '0901000002', status: 'ACTIVE', title: 'Chuyên viên tư vấn', created_at: d(-180) },
  { id: 'u_cskh2', role: 'CSKH', full_name: 'Lê Minh Tú', email: 'tu.le@evora.vn', phone: '0901000003', status: 'ACTIVE', title: 'Chuyên viên CSKH', created_at: d(-160) },
  { id: 'u_mgr', role: 'MANAGER', full_name: 'Phạm Quốc Bảo', email: 'bao.pham@evora.vn', phone: '0901000004', status: 'ACTIVE', title: 'Giám đốc dự án', created_at: d(-190) },
  { id: 'u_em1', role: 'EVENT_MANAGER', full_name: 'Đỗ Thanh Hương', email: 'huong.do@evora.vn', phone: '0901000005', status: 'ACTIVE', title: 'Quản lý sự kiện', created_at: d(-170) },
  { id: 'u_em2', role: 'EVENT_MANAGER', full_name: 'Vũ Đức Long', email: 'long.vu@evora.vn', phone: '0901000006', status: 'ACTIVE', title: 'Quản lý sự kiện', created_at: d(-150) },
  { id: 'u_st1', role: 'STAFF', full_name: 'Bùi Ngọc Mai', email: 'mai.bui@evora.vn', phone: '0901000007', status: 'ACTIVE', title: 'Điều phối hậu cần', created_at: d(-140) },
  { id: 'u_st2', role: 'STAFF', full_name: 'Hoàng Gia Huy', email: 'huy.hoang@evora.vn', phone: '0901000008', status: 'ACTIVE', title: 'Kỹ thuật âm thanh - ánh sáng', created_at: d(-130) },
  { id: 'u_st3', role: 'STAFF', full_name: 'Ngô Phương Linh', email: 'linh.ngo@evora.vn', phone: '0901000009', status: 'ACTIVE', title: 'Thiết kế & truyền thông', created_at: d(-120) },
  { id: 'u_st4', role: 'STAFF', full_name: 'Đặng Quang Vinh', email: 'vinh.dang@evora.vn', phone: '0901000010', status: 'ACTIVE', title: 'Điều phối sân khấu', created_at: d(-110) },
  { id: 'u_st5', role: 'STAFF', full_name: 'Phan Khánh Vy', email: 'vy.phan@evora.vn', phone: '0901000011', status: 'LOCKED', title: 'Lễ tân - tiếp đón', created_at: d(-100) },
  { id: 'u_cus1', role: 'CUSTOMER', full_name: 'Lý Hải Yến', email: 'yen.ly@techvina.vn', phone: '0912345678', status: 'ACTIVE', title: 'Trưởng phòng Hành chính - TechVina', created_at: d(-60) },
  { id: 'u_cus2', role: 'CUSTOMER', full_name: 'Trịnh Công Sơn', email: 'son.trinh@greenhome.vn', phone: '0987654321', status: 'ACTIVE', title: 'Giám đốc Marketing - GreenHome', created_at: d(-40) },
  { id: 'u_cus3', role: 'CUSTOMER', full_name: 'Mạc Thùy Dung', email: 'dung.mac@gmail.com', phone: '0934567890', status: 'INACTIVE', created_at: d(-5) },
]

export const customers: Customer[] = [
  { id: 'c_techvina', user_id: 'u_cus1', customer_type: 'COMPANY', name: 'Công ty CP Công nghệ TechVina', contact_name: 'Lý Hải Yến', email: 'yen.ly@techvina.vn', phone: '0912345678', address: '25 Duy Tân, Cầu Giấy, Hà Nội', note: 'Khách hàng thân thiết, ưu tiên phản hồi trong ngày.', created_by: 'u_cskh1', created_at: d(-58) },
  { id: 'c_greenhome', user_id: 'u_cus2', customer_type: 'COMPANY', name: 'GreenHome Real Estate', contact_name: 'Trịnh Công Sơn', email: 'son.trinh@greenhome.vn', phone: '0987654321', address: '72 Lê Thánh Tôn, Quận 1, TP.HCM', created_by: 'u_cskh2', created_at: d(-38) },
  { id: 'c_vietbank', customer_type: 'COMPANY', name: 'Ngân hàng TMCP VietBank - CN Hà Nội', contact_name: 'Đinh Thị Hồng', email: 'hong.dinh@vietbank.vn', phone: '0243888999', address: '18 Lý Thường Kiệt, Hoàn Kiếm, Hà Nội', created_by: 'u_cskh1', created_at: d(-90) },
  { id: 'c_minhanh', customer_type: 'INDIVIDUAL', name: 'Nguyễn Minh Anh', email: 'minhanh.ng@gmail.com', phone: '0978111222', address: 'Long Biên, Hà Nội', note: 'Tổ chức tiệc cưới, quan tâm phong cách tối giản.', created_by: 'u_cskh2', created_at: d(-12) },
  { id: 'c_fpoly', customer_type: 'COMPANY', name: 'Trường Đại học Kinh tế Quốc dân', contact_name: 'Lưu Văn Tài', email: 'tai.luu@neu.edu.vn', phone: '0243869000', address: '207 Giải Phóng, Hai Bà Trưng, Hà Nội', created_by: 'u_cskh1', created_at: d(-25) },
]
