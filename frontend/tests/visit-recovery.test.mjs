import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { useBookingRecovery } from '../src/composables/useBookingRecovery.ts'
import { clinicalGrants, createPayment, paymentDetail, revokeGrant } from '../src/api/user.ts'
import { catalogClinics, catalogServices, demoSession, resetDemo, updateServices } from '../src/api/demo.ts'
import { toast } from '../src/utils/toast.ts'

const input = { petId: 5, doctorId: 11, scheduleId: 9, symptom: '预约描述', conditionVersion: 'v1' }
const order = { id: 19, status: 0, payStatus: 0 }
const ok = data => Response.json({ code: 200, data })
const recover = (account = 7) => useBookingRecovery(account, () => {})
let calls
let replies

beforeEach(() => {
  calls = []
  replies = []
  globalThis.sessionStorage = {
    getItem(key) { return this[key] ?? null },
    setItem(key, text) { this[key] = text },
    removeItem(key) { delete this[key] }
  }
  globalThis.window = { confirm: () => true }
  globalThis.localStorage = { getItem: key => key.includes('admin') ? 'admin' : 'owner' }
  globalThis.location = { pathname: '/' }
  globalThis.fetch = async (url, init) => {
    calls.push({ url, ...init })
    const next = replies.shift()
    if (next instanceof Error) throw next
    return next || ok({})
  }
  toast.error = () => {}
})

test('应答丢失后核对原键，切账号不可见，刷新后取消原预约', async () => {
  const first = recover()
  replies.push(new TypeError('lost'), ok(order))
  await assert.rejects(first.send(input, '周一复查'))
  assert.deepEqual(first.order.value, order)
  assert.equal(calls[1].url, '/api/client/appointment/resolve')
  assert.equal(calls[0].headers['Idempotency-Key'], calls[1].headers['Idempotency-Key'])
  assert.equal(recover(8).pending.value, null)
  const again = recover()
  assert.equal(again.pending.value.summary, '周一复查')
  await assert.rejects(again.send(input, '另约'), /核对/)
  replies.push(ok(order))
  await again.retry()
  assert.equal(calls.length, 3)
  window.confirm = () => false
  await again.cancel()
  assert.ok(again.order.value)
  window.confirm = () => true
  await again.cancel()
  assert.equal(calls.at(-1).url, '/api/client/appointment/19/cancel')
  assert.equal(recover().pending.value, null)
})

test('查询中断保留意图，重试发回原表单和相同键，付款后解除未决标志', async () => {
  const state = recover()
  replies.push(new TypeError('lost'), new TypeError('offline'))
  await assert.rejects(state.send(input, '复查'))
  assert.match(state.notice.value, /暂时无法核对/)
  replies.push(ok(null), ok(order))
  await state.retry()
  assert.deepEqual(JSON.parse(calls.at(-1).body), input)
  assert.equal(calls.at(-1).headers['Idempotency-Key'], calls[0].headers['Idempotency-Key'])
  replies.push(ok({ ...order, payStatus: 1 }))
  await state.lookup()
  assert.equal(recover().pending.value, null)
  assert.equal(state.checking.value, false)
})

test('明确拒绝、已完成重放和用户主动另约允许重新选择', async () => {
  const created = []
  const state = useBookingRecovery(7, result => created.push(result.id))
  replies.push(Response.json({ code: 409, msg: '条件改变' }), ok({ ...order, status: 2 }), ok(order))
  await assert.rejects(state.send(input, '旧时段'))
  assert.equal(state.pending.value, null)
  await state.send(input, '已完成')
  assert.equal(state.pending.value, null)
  await state.send(input, '新时段')
  assert.ok(state.pending.value)
  window.confirm = () => false
  state.another()
  assert.ok(state.pending.value)
  window.confirm = () => true
  state.another()
  assert.equal(state.pending.value, null)
  assert.deepEqual(created, [19, 19])
})

test('演示切换、服务维护、退款查单和授权接口使用各自方法及业务 ID', async () => {
  await catalogClinics()
  await catalogServices()
  await demoSession({ role: 'OWNER' })
  await resetDemo()
  await updateServices(2, [4])
  await createPayment(19, 'MOCK')
  await paymentDetail('pay one')
  await clinicalGrants()
  await revokeGrant(5)
  for (const i of [2, 3]) assert.equal(calls[i].headers['X-Yuzhua-Demo'], '1')
  assert.deepEqual(calls.slice(0, 5).map(c => [c.method, c.url]), [
    ['GET', '/api/client/catalog/clinics'],
    ['GET', '/api/client/catalog/services'],
    ['POST', '/api/demo/session'],
    ['POST', '/api/demo/reset'],
    ['PUT', '/api/admin/clinic/2/services']
  ])
  assert.deepEqual(JSON.parse(calls[2].body), { role: 'OWNER' })
  assert.deepEqual(JSON.parse(calls[4].body), { itemIds: [4] })
  assert.deepEqual(JSON.parse(calls[5].body), { appointmentId: 19, channel: 'MOCK' })
  assert.deepEqual(calls.slice(6).map(c => c.url), [
    '/api/client/payments/pay%20one', '/api/client/clinical-grants', '/api/client/clinical-grants/5/revoke'
  ])
})
