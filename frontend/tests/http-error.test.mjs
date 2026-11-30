import assert from 'node:assert/strict'
import { test } from 'node:test'
import { httpFailureAction } from '../src/api/httpError.ts'

const business = (code, msg, silent = false) =>
  httpFailureAction({ business: true, code, msg, silent })
const network = (timeout, silent = false) =>
  httpFailureAction({ business: false, timeout, silent })

test('业务失败按 silent 与 401 决定提示、静默或强制重登', () => {
  assert.deepEqual(business(400, '该时段已约满'), { type: 'notify', message: '该时段已约满' })
  assert.deepEqual(business(400, ''), { type: 'notify', message: '操作未成功' })
  assert.deepEqual(business(400, '该时段已约满', true), { type: 'silent' })
  assert.deepEqual(business(403, '无权访问', true), { type: 'silent' })
  assert.deepEqual(business(401, '请先登录'), { type: 'reauth' })
  assert.deepEqual(business(401, '请先登录', true), { type: 'reauth' }, '静默请求的 401 仍需重新登录')
})

test('网络与超时错误受 silent 开关控制', () => {
  assert.deepEqual(network(false), { type: 'notify', message: '连接失败，请稍后重试' })
  assert.deepEqual(network(true), { type: 'notify', message: '请求超时，请稍后重试' })
  assert.deepEqual(network(false, true), { type: 'silent' })
  assert.deepEqual(network(true, true), { type: 'silent' })
})
