// Ngày tương đối so với hôm nay để dữ liệu demo luôn "mới"
export function d(offsetDays: number, hour = 9, minute = 0) {
  const value = new Date()
  value.setDate(value.getDate() + offsetDays)
  value.setHours(hour, minute, 0, 0)
  return value.toISOString()
}
