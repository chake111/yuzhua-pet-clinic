import type { RequestBody } from '../api/types.ts'
import { newIdempotencyKey } from '../utils/idempotencyKey.ts'
import { draftStore } from '../utils/drafts.ts'

export type BookingInput = RequestBody<'/client/appointment', 'post'>

export interface BookingIntent {
  key: string
  summary: string
  doctorId: number
  petId: number
  scheduleId: number
}

export function bookingIntent(account?: number) {
  const key = 'yuzhua_booking_pending_v1_' + account
  const payload = draftStore('client', account, 'unresolved-booking')
  let memory: BookingIntent | null = null
  function read(): BookingIntent | null {
    if (!account) return null
    try {
      const item = JSON.parse(sessionStorage.getItem(key) || 'null') as BookingIntent | null
      if (item && typeof item.key === 'string' && typeof item.summary === 'string') return item
    } catch {
    }
    return memory
  }
  function start(input: BookingInput, summary: string) {
    const current = read()
    if (current) throw new Error('请先核对上次挂号结果')
    const intent = { key: newIdempotencyKey(), summary, doctorId: input.doctorId,
      petId: input.petId, scheduleId: input.scheduleId }
    memory = intent
    if (account) {
      try { sessionStorage.setItem(key, JSON.stringify(intent)) } catch {
      }
      payload.save(JSON.stringify({ key: intent.key, input }))
    }
    return intent
  }
  function retry(intent: BookingIntent): BookingInput | null {
    try {
      const body = JSON.parse(payload.read()?.data || 'null') as { key: string; input: BookingInput } | null
      return body?.key === intent.key ? body.input : null
    } catch { return null }
  }
  function clear(intent: BookingIntent) {
    if (read()?.key !== intent.key) return
    memory = null
    payload.remove()
    try { sessionStorage.removeItem(key) } catch {
    }
  }
  return { read, start, retry, clear }
}
