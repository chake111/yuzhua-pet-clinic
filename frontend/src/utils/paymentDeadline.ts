export interface OrderPaymentSnapshot {
  status?: number
  payStatus?: number
  payDeadline?: string | null
}

export function parsePayDeadlineMs(payDeadline: string | null | undefined): number {
  if (!payDeadline) return Number.NaN
  const normalized = String(payDeadline).trim().replace(' ', 'T')
  return new Date(normalized).getTime()
}

export function computePayDeadlineMs(createdAt: string | number | Date, timeoutMinutes: number): number {
  const base = createdAt instanceof Date
    ? createdAt.getTime()
    : typeof createdAt === 'number'
      ? createdAt
      : parsePayDeadlineMs(createdAt)
  if (!Number.isFinite(base)) return Number.NaN
  return base + timeoutMinutes * 60_000
}

export function needPayment(order: OrderPaymentSnapshot | null | undefined): boolean {
  return order?.status === 0 && order?.payStatus === 0
}

export function canSubmitPayment(order: OrderPaymentSnapshot | null | undefined, nowMs = Date.now()): boolean {
  if (!needPayment(order)) return false
  const deadlineMs = parsePayDeadlineMs(order?.payDeadline)
  return Number.isFinite(deadlineMs) && deadlineMs > nowMs
}

export function isPayExpired(order: OrderPaymentSnapshot | null | undefined, nowMs = Date.now()): boolean {
  if (!needPayment(order) || !order?.payDeadline) return false
  return !canSubmitPayment(order, nowMs)
}

export function remainingPaySeconds(order: OrderPaymentSnapshot | null | undefined, nowMs = Date.now()): number {
  if (!needPayment(order)) return 0
  const deadlineMs = parsePayDeadlineMs(order?.payDeadline)
  if (!Number.isFinite(deadlineMs)) return 0
  return Math.max(0, Math.floor((deadlineMs - nowMs) / 1000))
}

export function formatPayCountdown(remainMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(remainMs / 1000))
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0')
  const seconds = String(totalSeconds % 60).padStart(2, '0')
  return `${minutes}:${seconds}`
}
