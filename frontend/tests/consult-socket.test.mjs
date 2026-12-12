import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { ConsultSocket, isServerFrame } from '../src/realtime/consultSocket.ts'

const originalWebSocketDesc = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket')
const originalLocationDesc = Object.getOwnPropertyDescriptor(globalThis, 'location')
const originalLocalStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
const originalSetTimeout = globalThis.setTimeout
const originalClearTimeout = globalThis.clearTimeout
const originalSetInterval = globalThis.setInterval
const originalClearInterval = globalThis.clearInterval

function restoreGlobal(name, desc) {
  if (desc) {
    Object.defineProperty(globalThis, name, desc)
  } else {
    delete globalThis[name]
  }
}

class FakeWebSocket {
  static OPEN = 1
  constructor(url) {
    this.url = url
    this.readyState = 1
    this.sent = []
    this.closed = false
    sockets.push(this)
  }
  send(raw) {
    this.sent.push(JSON.parse(raw))
  }
  close() {
    this.closed = true
  }
}

const sockets = []
let scheduledTimeouts = []
let scheduledIntervals = []
let nextTimerId = 1

beforeEach(() => {
  sockets.length = 0
  scheduledTimeouts = []
  scheduledIntervals = []
  nextTimerId = 1
  globalThis.WebSocket = FakeWebSocket
  globalThis.location = { protocol: 'https:', host: 'yuzhua-petclinic.top' }
  globalThis.localStorage = { getItem: () => 'jwt-abc', setItem() {}, removeItem() {} }
  globalThis.setTimeout = (fn, ms) => {
    const id = nextTimerId++
    scheduledTimeouts.push({ id, fn, ms, cleared: false })
    return id
  }
  globalThis.clearTimeout = (id) => {
    const item = scheduledTimeouts.find((t) => t.id === id)
    if (item) item.cleared = true
  }
  globalThis.setInterval = (fn, ms) => {
    const id = nextTimerId++
    scheduledIntervals.push({ id, fn, ms, cleared: false })
    return id
  }
  globalThis.clearInterval = (id) => {
    const item = scheduledIntervals.find((t) => t.id === id)
    if (item) item.cleared = true
  }
})

after(() => {
  restoreGlobal('WebSocket', originalWebSocketDesc)
  restoreGlobal('location', originalLocationDesc)
  restoreGlobal('localStorage', originalLocalStorageDesc)
  globalThis.setTimeout = originalSetTimeout
  globalThis.clearTimeout = originalClearTimeout
  globalThis.setInterval = originalSetInterval
  globalThis.clearInterval = originalClearInterval
})

test('isServerFrame 精准识别 11 种合法 WS 服务端帧并拒绝残缺或未知帧', () => {
  assert.equal(isServerFrame({ type: 'READY', name: 'u1' }), true)
  assert.equal(isServerFrame({ type: 'HISTORY', sessionId: 9, messages: [] }), true)
  assert.equal(
    isServerFrame({ type: 'ACK', sessionId: 9, requestId: '1', message: { id: 1, sessionId: 9, content: 'hi' } }),
    true
  )
  assert.equal(isServerFrame({ type: 'MESSAGE_VISIBILITY', sessionId: 9, messageId: 10, hidden: 1 }), true)
  assert.equal(isServerFrame({ type: 'MSG', message: { id: 1 } }), true)
  assert.equal(isServerFrame({ type: 'READ', sessionId: 9, readMessageIds: [1, 2], role: 'client' }), true)
  assert.equal(isServerFrame({ type: 'PRESENCE', sessionId: 9, doctorOnline: false }), true)
  assert.equal(isServerFrame({ type: 'SESSION', sessionId: 9, status: 2 }), true)
  assert.equal(isServerFrame({ type: 'MODERATION', sessionId: 9, moderateStatus: 0 }), true)
  assert.equal(isServerFrame({ type: 'ERROR', msg: '会话已关闭', requestId: '2' }), true)
  assert.equal(isServerFrame({ type: 'PONG' }), true)

  assert.equal(isServerFrame(null), false)
  assert.equal(isServerFrame({ type: 'UNKNOWN' }), false)
  assert.equal(isServerFrame({ type: 'ACK', requestId: '1', message: { id: 1 } }), false)
  assert.equal(isServerFrame({ type: 'HISTORY', sessionId: '9', messages: [] }), false)
  assert.equal(isServerFrame({ type: 'PRESENCE', sessionId: 9, doctorOnline: 'yes' }), false)
  assert.equal(isServerFrame({ type: 'MSG', message: 'not-an-object' }), false)
  assert.equal(isServerFrame({ type: 'READ', sessionId: 9, readMessageIds: [1], role: 7 }), false)
  assert.equal(isServerFrame({ type: 'SESSION', sessionId: 9, status: '2' }), false)
  assert.equal(isServerFrame({ type: 'MODERATION', sessionId: 9 }), false)
  assert.equal(isServerFrame({ type: 'MESSAGE_VISIBILITY', sessionId: 9, messageId: Number.NaN, hidden: 1 }), false)
})

test('isServerFrame 不把原型链上的键名当作合法帧类型', () => {
  for (const type of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
    assert.equal(isServerFrame({ type }), false)
  }
})

test('buildUrl 不带 query token 或 sessionId 且 onopen 发送首帧 AUTH', () => {
  const states = []
  const frames = []
  const socket = new ConsultSocket({
    kind: 'client',
    onState: (s) => states.push(s),
    onFrame: (f) => frames.push(f)
  })
  assert.equal(socket.buildUrl(), 'wss://yuzhua-petclinic.top/api/ws/consult')

  socket.connect(42)
  const ws = sockets[0]
  assert.equal(ws.url, 'wss://yuzhua-petclinic.top/api/ws/consult')
  assert.deepEqual(states, ['connect'])

  ws.onopen()
  assert.deepEqual(ws.sent, [{ type: 'AUTH', token: 'jwt-abc', sessionId: 42 }])
  assert.deepEqual(states, ['connect'])
  assert.equal(scheduledIntervals.length, 0)

  socket.close()
})

test('READY 到达前拦截 send 与 chatConfirmed，READY 后转 open、清零 retry 并启动心跳', async () => {
  const states = []
  const frames = []
  const socket = new ConsultSocket({
    onState: (s) => states.push(s),
    onFrame: (f) => frames.push(f)
  })
  socket.connect(9)
  const ws = sockets[0]
  ws.onopen()

  assert.equal(socket.send({ type: 'PING' }), false)
  await assert.rejects(socket.chatConfirmed('hello', 'TEXT'), /连接尚未完成鉴权/)

  ws.onmessage({ data: JSON.stringify({ type: 'READY', name: '张三' }) })
  assert.deepEqual(states, ['connect', 'open'])
  assert.equal(frames.length, 1)
  assert.equal(frames[0].type, 'READY')
  assert.equal(scheduledIntervals.length, 1)
  assert.equal(scheduledIntervals[0].ms, 15000)

  assert.equal(socket.send({ type: 'PING' }), true)
  assert.deepEqual(ws.sent.at(-1), { type: 'PING' })

  socket.close()
})

test('鉴权或权限终态原因直接转 failed 停止退避重连', () => {
  for (const reason of ['unauthorized', 'forbidden', 'account disabled', 'unauthenticated']) {
    sockets.length = 0
    scheduledTimeouts = []
    const states = []
    const socket = new ConsultSocket({ onState: (s) => states.push(s) })
    socket.connect(9)
    const ws = sockets[0]
    ws.onopen()
    ws.onclose({ reason })
    assert.deepEqual(states, ['connect', 'failed'])
    assert.equal(scheduledTimeouts.length, 0)
  }
})

test('auth timeout 与 too many pending sessions 按指数退避重连且 READY 重置 retry', () => {
  const states = []
  const socket = new ConsultSocket({ onState: (s) => states.push(s) })
  socket.connect(9)

  sockets[0].onopen()
  sockets[0].onclose({ reason: 'auth timeout' })
  assert.equal(scheduledTimeouts.at(-1).ms, 500)
  scheduledTimeouts.at(-1).fn()

  sockets[1].onopen()
  sockets[1].onclose({ reason: 'too many pending sessions' })
  assert.equal(scheduledTimeouts.at(-1).ms, 1000)
  scheduledTimeouts.at(-1).fn()

  sockets[2].onopen()
  sockets[2].onmessage({ data: JSON.stringify({ type: 'READY', name: '张三' }) })
  sockets[2].onclose({ reason: '' })
  assert.equal(scheduledTimeouts.at(-1).ms, 500)
  assert.ok(states.includes('open'))

  socket.close()
})

test('PONG 取消心跳截止计时，半开连接关闭后可重连', () => {
  const socket = new ConsultSocket({})
  socket.connect(9)
  const ws = sockets[0]
  ws.onopen()
  ws.onmessage({ data: JSON.stringify({ type: 'READY', name: '张三' }) })
  scheduledIntervals.at(-1).fn()
  const timer = scheduledTimeouts.at(-1)
  assert.equal(timer.ms, 10000)
  ws.onmessage({ data: JSON.stringify({type: 'PONG'}) })
  assert.equal(timer.cleared, true)
  scheduledIntervals.at(-1).fn()
  scheduledTimeouts.at(-1).fn()
  assert.equal(ws.closed, true)
  socket.reconnect()
  assert.equal(sockets.length, 2)
  socket.close()
  socket.reconnect()
  assert.equal(sockets.length, 2)
})
