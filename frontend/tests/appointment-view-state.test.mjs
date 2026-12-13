import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deriveAppointmentViewState } from '../src/domain/appointmentViewState.ts'

const now = Date.parse('2026-12-10T10:00:00+08:00')
const appointment = { appointmentDate: '2026-12-10', status: 0, payStatus: 0 }

test('已到院停诊时展示交接状态并关闭常规取消入口', () => {
  for (const status of [0, 1]) {
    const state = deriveAppointmentViewState({ ...appointment, status, payStatus: 1, handoverPending: true }, now)
    assert.equal(state.statusText, '停诊待交接')
    assert.equal(state.canCancel, false)
    assert.equal(state.canPay, false)
  }
})

test('待支付精确到截止毫秒，缺失截止仍可取消', () => {
  const waiting = { ...appointment, payDeadline: '2026-12-10T10:00:00+08:00' }
  const before = deriveAppointmentViewState(waiting, now - 1)
  assert.equal(before.canPay, true)
  assert.equal(before.canCancel, true)
  assert.equal(before.statusText, '待支付')
  assert.equal(before.statusTone, 'warning')
  assert.equal(before.payment, 'unpaid')
  assert.equal(before.needsPayment, true)
  assert.equal(before.paymentExpired, false)
  const at = deriveAppointmentViewState(waiting, now)
  assert.equal(at.canPay, false)
  assert.equal(at.canCancel, false)
  assert.equal(at.statusText, '支付已超时')
  assert.equal(at.statusTone, 'danger')
  assert.equal(at.paymentExpired, true)
  const missing = deriveAppointmentViewState(appointment, now)
  assert.equal(missing.canPay, false)
  assert.equal(missing.canCancel, true)
  assert.equal(missing.statusText, '待支付')
})

test('预约和支付状态共同决定展示和可用操作', () => {
  for (const [status, payStatus, stage, payment, statusText, statusTone, canCancel, canReview, closed] of [
    [0, 1, 'pending', 'paid', '待接诊', 'warning', true, false, false],
    [1, 1, 'accepted', 'paid', '就诊中', 'ongoing', false, false, false],
    [2, 1, 'completed', 'paid', '已完成', 'success', false, true, false],
    [3, 2, 'cancelled', 'refunded', '已取消', 'terminated', false, false, true],
    [4, 1, 'no-show', 'paid', '未到诊', 'terminated', false, false, true],
    [undefined, undefined, 'unknown', 'unknown', '—', 'plain', false, false, false]
  ]) {
    const state = deriveAppointmentViewState({ ...appointment, status, payStatus }, now)
    assert.deepEqual(
      [state.stage, state.payment, state.statusText, state.statusTone, state.canCancel, state.canReview, state.closed],
      [stage, payment, statusText, statusTone, canCancel, canReview, closed]
    )
    assert.equal(state.canPay, false)
    assert.equal(state.hasMedicalRecord, false)
  }
  const complete = { ...appointment, status: 2, payStatus: 1, recordId: 123, isReviewed: 1 }
  const state = deriveAppointmentViewState(complete, now)
  assert.equal(state.isReviewed, true)
  assert.equal(state.canReview, false)
  assert.equal(state.hasMedicalRecord, true)
})
