import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { launchBrowser } from '../lib/playwright-launch.mjs'
import { base } from './local-fixture.mjs'

assert.notEqual(base[0], base[1])
const { browser } = await launchBrowser({ headless: true })
try {
  const context = await browser.newContext()
  const call = async (i, path, token, data) => {
    const headers = { 'X-Yuzhua-Demo': '1' }
    if (token) headers.Authorization = 'Bearer ' + token
    const response = await context.request.fetch(base[i] + path, {
      headers, method: data ? 'POST' : 'GET', data, maxRedirects: 0
    })
    const result = await response.json()
    assert.equal(result.code, 200, path + ' ' + result.msg)
    return result.data
  }
  const space = await call(0, '/demo/workspaces', null, {})
  assert.ok(space.enabled && space.id > 1)
  const owner = await call(0, '/demo/session', null, { role: 'OWNER' })
  const doctor = await call(1, '/demo/session', null, { role: 'DOCTOR' })
  const [pet] = await call(0, '/client/pet', owner.token)
  const { id } = await call(0, '/client/consult/sessions', owner.token, {
    doctorId: doctor.doctorId, petId: pet.id, symptom: '双节点消息计时'
  })

  async function connect(index, token) {
    const page = await context.newPage()
    await page.goto(base[index] + '/actuator/health/readiness')
    await page.evaluate(({ token, id }) => {
      const ws = new WebSocket('ws://' + location.host + '/api/ws/consult')
      window.frames = []
      const clock = () => performance.timeOrigin + performance.now()
      ws.onopen = () => ws.send(JSON.stringify({ type: 'AUTH', token, sessionId: id }))
      ws.onmessage = event => window.frames.push({ received: clock(), ...JSON.parse(event.data) })
      ws.onclose = e => window.frames.push({ type: 'CLOSED', msg: e.code + ' ' + e.reason })
      window.emitMessage = data => {
        const text = JSON.stringify({ type: 'CHAT', sessionId: id, msgType: 'TEXT', ...data })
        const start = clock()
        ws.send(text)
        return start
      }
    }, { token, id })
    async function next(type) {
      await page.waitForFunction(t => window.frames.some(f => [t, 'ERROR', 'CLOSED'].includes(f.type)),
        type, { timeout: 15000 })
      const frame = await page.evaluate(t => {
        const index = window.frames.findIndex(f => [t, 'ERROR', 'CLOSED'].includes(f.type))
        return window.frames.splice(index, 1)[0]
      }, type)
      assert.equal(frame.type, type, frame.msg)
      return frame
    }
    await next('HISTORY')
    return { next, send: data => page.evaluate(payload => window.emitMessage(payload), data) }
  }

  const peers = await Promise.all([connect(0, owner.token), connect(1, doctor.token)])
  await call(1, '/admin/consult/' + id + '/accept', doctor.token, {})
  await peers[0].next('SESSION')
  const seen = new Set()
  for (let round = 0; round <= 5; round++) {
    const times = []
    for (let i = 0; i < (round ? 20 : 4); i++) {
      const requestId = randomUUID()
      const content = '模拟消息-' + round + '-' + i
      const sender = peers[i % 2]
      const receiver = peers[1 - i % 2]
      const start = await sender.send({ requestId, content, clientMessageId: randomUUID() })
      const [ack, echo, msg] = await Promise.all([
        sender.next('ACK'), sender.next('MSG'), receiver.next('MSG')
      ])
      assert.equal(ack.message.id, echo.message.id)
      assert.equal(ack.requestId, requestId)
      assert.equal(ack.message.id, msg.message.id)
      assert.equal(msg.message.content, content)
      assert.ok(!seen.has(msg.message.id))
      seen.add(msg.message.id)
      assert.ok(msg.received >= start)
      times.push(Math.round((msg.received - start) * 10) / 10)
    }
    const sorted = [...times].sort((a, b) => a - b)
    const p95 = sorted[Math.ceil(times.length * 0.95) - 1]
    console.log(JSON.stringify({ round, count: times.length, p95, ms: times }))
  }
  await call(1, '/admin/consult/' + id + '/close', doctor.token, { summary: '计时结束' })
  assert.equal(seen.size, 104)
} finally {
  await browser.close()
}
