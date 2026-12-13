// T-310 – e2e đọc thông báo từ Notification Service (8085) thay cho Event /notifications.
// Thông báo đi qua outbox (Event ghi outbox_events → tiến trình nền gửi mỗi ~2 s) nên trước khi đọc phải chờ outbox
// gửi xong: thăm dò số sự kiện pending (tối đa ~10 s) thay vì sleep cố định.
import { setTimeout as sleep } from 'node:timers/promises'
import { sql } from './lib-db.mjs'

export const NS = 'http://127.0.0.1:8085'

/** Chờ tới khi không còn sự kiện outbox đến hạn chưa gửi. Trả true nếu đã hết, false nếu quá thời gian. */
export async function settleOutbox(timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const [[pending]] = sql('event', "select count(*) from outbox_events where status = 'pending' and next_attempt_at <= now() + interval '5 seconds'")
    if (Number(pending) === 0) {
      // Sự kiện đang chờ thử lại (Notification từng lỗi ⇒ lùi ≥ 1 phút) sẽ không kịp tới trong lượt kiểm này: nói rõ thay vì FAIL "câm"
      const [[later, error]] = sql('event', "select count(*), max(last_error) from outbox_events where status = 'pending'")
      if (Number(later) > 0) console.log(`⚠ outbox còn ${later} sự kiện chờ thử lại (lỗi gần nhất: ${error || '?'}) – thông báo liên quan có thể chưa tới; kiểm 8085 rồi chạy lại`)
      return Number(later) === 0
    }
    if (Date.now() > deadline) return false
    await sleep(250)
  }
}

/** Gọi API Notification sau khi outbox đã gửi xong: nfy(call, `${NS}/notifications`, 'GET', null, token) */
export async function nfy(call, ...args) {
  await settleOutbox()
  return call(...args)
}
