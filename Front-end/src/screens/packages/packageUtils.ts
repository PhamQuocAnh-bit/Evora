import { can, PERM } from '../../app/permissions'

/** Người soạn gói: Quản lý / admin (quyền báo giá + giám sát) – cùng điều kiện máy chủ */
export const canManagePackages = (user: Parameters<typeof can>[0]) => can(user, [PERM.QUOTATION_MANAGE]) && can(user, [PERM.EVENT_SUPERVISE])

export const durationLabel = (hours: number) => (hours >= 24 && hours % 24 === 0 ? `${hours / 24} ngày` : `${hours} giờ`)
