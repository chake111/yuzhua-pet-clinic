import assert from 'node:assert/strict'
import { launchBrowser } from '../lib/playwright-launch.mjs'
import { base, sql } from './local-fixture.mjs'
import { execFileSync } from 'node:child_process'

const redis = process.env.BENCH_REDIS_CONTAINER
assert.match(redis ?? '', /^yz-check-booking[0-9]+-redis-1$/, '请指定独立压测缓存 BENCH_REDIS_CONTAINER')
assert.equal(redis, process.env.BENCH_DB_CONTAINER?.replace(/-db-1$/, '-redis-1'))
const { browser } = await launchBrowser({ headless: true })
async function demo() {
  const context = await browser.newContext()
  async function call(path, data, token) {
    const headers = { 'X-Yuzhua-Demo': '1' }
    if (token) headers.Authorization = 'Bearer ' + token
    const response = await context.request.fetch(base[0] + path, { method: data === null ? 'GET' : 'POST',
      data: data ?? undefined, headers })
    const reply = await response.json()
    assert.equal(reply.code, 200, reply.msg)
    return reply.data
  }
  const workspace = await call('/demo/workspaces', {})
  assert.equal(workspace.enabled, true)
  assert.ok(workspace.id > 1 && Number.isSafeInteger(workspace.id))
  const owner = await call('/demo/session', { role: 'OWNER' })
  const doctor = await call('/demo/session', { role: 'DOCTOR' })
  return { context, call, workspace, owner, doctor }
}

async function socket(context, node, token, sessionId) {
  const page = await context.newPage()
  const origin = new URL(base[node]).origin
  await page.goto(origin + '/api/actuator/health/readiness')
  await page.evaluate(({ token, sessionId }) => {
    window.framesReceived = []
    const socket = new WebSocket('ws://' + location.host + '/api/ws/consult')
    window.ws = socket
    socket.onopen = () => socket.send(JSON.stringify({ type: 'AUTH', token, sessionId }))
    socket.onmessage = event => window.framesReceived.push(JSON.parse(event.data))
    socket.onclose = event => window.framesReceived.push({ type: 'CLOSED', reason: event.reason, code: event.code })
  }, { token, sessionId })
  async function next(type) {
    await page.waitForFunction(name => window.framesReceived.some(f => f.type === name), type, { timeout: 15000 })
    return page.evaluate(name => {
      const i = window.framesReceived.findIndex(f => f.type === name)
      return window.framesReceived.splice(i, 1)[0]
    }, type)
  }
  return { next, send: payload => page.evaluate(data => window.ws.send(JSON.stringify(data)), payload) }
}

try {
  const a = await demo()
  const b = await demo()
  const [pet] = await a.call('/client/pet', null, a.owner.token)
  const session = await a.call('/client/consult/sessions', {
    doctorId: a.doctor.doctorId, petId: pet.id, symptom: '演示隔离验证'
  }, a.owner.token)
  const room = session.id
  const noCookies = await browser.newContext()
  const denied = await socket(noCookies, 1, a.owner.token, room)
  assert.equal((await denied.next('CLOSED')).code, 1006)
  const wrong = await socket(b.context, 1, a.owner.token, room)
  const refused = await wrong.next('CLOSED')
  assert.equal(refused.reason, 'forbidden')
  const outsider = await socket(b.context, 1, b.owner.token, room)
  await outsider.next('ERROR')
  console.log('缺少空间 Cookie、Cookie 与身份不一致、跨空间订阅均被拒绝。')
  let user = await socket(a.context, 0, a.owner.token, room)
  let doctor = await socket(a.context, 1, a.doctor.token, room)
  await Promise.all([user.next('HISTORY'), doctor.next('HISTORY')])
  await a.call('/admin/consult/' + room + '/accept', {}, a.doctor.token)
  await user.next('SESSION')
  await user.send({ type: 'CHAT', sessionId: room, requestId: 'echo', clientMessageId: 'demo-0001', content: '模拟重连' })
  await doctor.next('MSG')
  execFileSync('docker', ['exec', redis, 'redis-cli', 'client', 'kill', 'type', 'pubsub'])
  assert.equal((await doctor.next('CLOSED')).reason, 'resync')
  assert.equal((await user.next('CLOSED')).reason, 'resync')
  user = await socket(a.context, 0, a.owner.token, room)
  doctor = await socket(a.context, 1, a.doctor.token, room)
  for (const active of [user, doctor]) {
    const history = await active.next('HISTORY')
    assert.equal(history.messages.filter(m => m.content === '模拟重连').length, 1)
  }
  console.log('独立 Redis 订阅中断后双节点重连，MySQL 恢复历史消息。')
  sql('UPDATE admin_user SET status=0 WHERE role=\'DOCTOR\' AND workspace_id=' + a.workspace.id)
  await doctor.send({ type: 'PING' })
  assert.equal((await doctor.next('CLOSED')).reason, 'account disabled')
  await a.call('/client/consult/' + room + '/close', {}, a.owner.token)
  const nextSpace = await a.call('/demo/reset', {})
  assert.notEqual(nextSpace.id, a.workspace.id)
  await user.send({ type: 'PING' })
  assert.equal((await user.next('CLOSED')).reason, 'account disabled')
  await outsider.send({ type: 'PING' })
  await outsider.next('PONG')
  console.log('医生禁用后关闭旧连接，宠主可结束会话。空间失效后旧连接关闭，另一空间心跳正常。')
} finally {
  await browser.close()
}
