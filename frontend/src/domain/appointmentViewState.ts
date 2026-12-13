import type { AppointmentVo, Schema } from '../api/types.ts'
import { APPT_STATUS, tagType, text } from '../utils/dict.ts'
import { canSubmitPayment, isPayExpired, needPayment } from './paymentDeadline.ts'

const VISIT_STAGES = {
  0: 'pending',
  1: 'accepted',
  2: 'completed',
  3: 'cancelled',
  4: 'no-show'
} as const satisfies Record<Schema<'AppointmentStatus'>, string>

const PAYMENT_STATES = {
  0: 'unpaid',
  1: 'paid',
  2: 'refunded'
} as const satisfies Record<Schema<'PayStatus'>, string>

export function deriveAppointmentViewState(appt: AppointmentVo, nowMs: number) {
  const stage = appt.status == null ? 'unknown' : VISIT_STAGES[appt.status]
  const payment = appt.payStatus == null ? 'unknown' : PAYMENT_STATES[appt.payStatus]
  const needsPayment = needPayment(appt)
  const paymentExpired = isPayExpired(appt, nowMs)
  const isReviewed = appt.isReviewed === 1

  return {
    stage,
    payment,
    needsPayment,
    paymentExpired,
    isReviewed,
    closed: stage === 'cancelled' || stage === 'no-show',
    statusText: appt.handoverPending ? '停诊待交接' : needsPayment ? (paymentExpired ? '支付已超时' : '待支付') : text(APPT_STATUS, appt.status),
    statusTone: appt.handoverPending ? 'warning' : needsPayment ? (paymentExpired ? 'danger' : 'warning') : tagType(APPT_STATUS, appt.status),
    canCancel: stage === 'pending' && !paymentExpired && !appt.handoverPending,
    canPay: canSubmitPayment(appt, nowMs),
    canReview: stage === 'completed' && !isReviewed,
    hasMedicalRecord: Boolean(appt.recordId)
  }
}
