import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import * as viewer from '../src/utils/imageViewer.ts'
import { ConsultSocket } from '../src/realtime/consultSocket.ts'
import { createConsultPanelController } from '../src/domain/consultPanelState.ts'

const originalWebSocketDesc = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket')
const originalLocationDesc = Object.getOwnPropertyDescriptor(globalThis, 'location')
const originalLocalStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

let behaviour = async () => {}
const toasts = []
const sockets = []

function restoreGlobal(name, desc) {
  if (desc) {
    Object.defineProperty(globalThis, name, desc)
  } else {
    delete globalThis[name]
  }
}

class FakeSocket {
  connect() {}
  close() {}
  read() {}
  chatConfirmed(content, msgType) {
    return behaviour(content, msgType)
  }
}

class FakeWebSocket {
  static OPEN = 1
  constructor(url) {
    this.url = url
    this.readyState = 1
    this.sent = []
    sockets.push(this)
  }
  send(raw) { this.sent.push(JSON.parse(raw)) }
  close() {}
}

function panel(kind = 'client', overrides = {}) {
  const ctrl = createConsultPanelController({
    getProps: () => ({
      sessionId: 9,
      kind,
      closed: false,
      previewOwner: null,
      peerLabel: '医生',
      doctorId: null
    }),
    emit: () => {},
    notify: {
      error: (m) => toasts.push(['error', m]),
      warning: (m) => toasts.push(['warning', m]),
      success: (m) => toasts.push(['success', m])
    },
    uploadFile: async () => ({ url: '/api/uploads/sent.png' }),
    fetchMessages: async () => ({ records: [], total: 0 }),
    createSocket: () => new FakeSocket(),
    openImageViewer: viewer.openImageViewer,
    closeImageViewerFor: viewer.closeImageViewerFor,
    toDateTime: (v) => v || '',
    ...overrides
  })
  ctrl.openConsult()
  ctrl.onFrame({ type: 'HISTORY', sessionId: 9, messages: [] })
  return ctrl
}

function openSocket() {
  const socket = new ConsultSocket({})
  socket.connect(9)
  const ws = sockets.at(-1)
  ws.onopen()
  assert.deepEqual(ws.sent[0], { type: 'AUTH', token: 'token', sessionId: 9 })
  ws.sent.length = 0
  ws.onmessage({ data: JSON.stringify({ type: 'READY', name: 'u1' }) })
  return { socket, ws }
}

beforeEach(() => {
  toasts.length = 0
  sockets.length = 0
  behaviour = async () => {}
  globalThis.WebSocket = FakeWebSocket
  globalThis.location = { protocol: 'http:', host: '127.0.0.1:5173' }
  globalThis.localStorage = { getItem: () => 'token', setItem() {}, removeItem() {} }
})

after(() => {
  restoreGlobal('WebSocket', originalWebSocketDesc)
  restoreGlobal('location', originalLocationDesc)
  restoreGlobal('localStorage', originalLocalStorageDesc)
  viewer.closeImageViewer()
})

test('保存回执到达后才清空草稿', async () => {
  const p = panel()
  p.draft.value = '呕吐两天了'
  await p.send()
  assert.equal(p.draft.value, '')
  assert.equal(p.sending.value, false)
})

test('业务拒绝保留草稿并提示原因', async () => {
  const p = panel()
  behaviour = async () => { throw new Error('问诊已结束，会话已关闭') }
  p.draft.value = '还需要注意什么'
  await p.send()
  assert.equal(p.draft.value, '还需要注意什么')
  assert.equal(p.sending.value, false)
  assert.deepEqual(toasts.at(-1), ['error', '问诊已结束，会话已关闭'])
})

test('非预期异常与断连同样保留草稿', async () => {
  for (const message of ['消息未保存，请稍后重试', '连接已断开，消息未发送']) {
    const p = panel()
    behaviour = async () => { throw new Error(message) }
    p.draft.value = '它今天不怎么吃东西'
    await p.send()
    assert.equal(p.draft.value, '它今天不怎么吃东西')
    assert.deepEqual(toasts.at(-1), ['error', message])
  }
})

test('发送期间新输入的文字不被回执清掉', async () => {
  const p = panel()
  let confirm
  behaviour = () => new Promise((resolve) => { confirm = resolve })
  p.draft.value = '第一段'
  const sending = p.send()
  p.draft.value = '第一段，补充：还伴随打喷嚏'
  confirm()
  await sending
  assert.equal(p.draft.value, '，补充：还伴随打喷嚏')
})

test('草稿被改写时整段保留，不吞用户新内容', async () => {
  const p = panel()
  let confirm
  behaviour = () => new Promise((resolve) => { confirm = resolve })
  p.draft.value = '旧的描述'
  const sending = p.send()
  p.draft.value = '完全重写的一段'
  confirm()
  await sending
  assert.equal(p.draft.value, '完全重写的一段')
})

test('空白草稿不触发发送', async () => {
  const p = panel()
  let calls = 0
  behaviour = async () => { calls++ }
  p.draft.value = '   \n  '
  await p.send()
  assert.equal(calls, 0)
})

test('图片与文字共用保存回执', async () => {
  const p = panel()
  let seen = null
  behaviour = async (content, type) => { seen = [content, type] }
  await p.sendImageFile(new File(['x'], 'x.png'))
  assert.deepEqual(seen, ['/api/uploads/sent.png', 'IMAGE'])
  assert.equal(p.sendingImage.value, false)
})

test('图片已上传但保存失败时明确提示', async () => {
  const p = panel()
  behaviour = async () => { throw new Error('连接已断开，消息未发送') }
  await p.sendImageFile(new File(['x'], 'x.png'))
  assert.deepEqual(toasts.at(-1), ['error', '图片未发送：连接已断开，消息未发送'])
})

test('ACK 按 requestId 对应到具体一次发送', async () => {
  const { socket, ws } = openSocket()
  const first = socket.chatConfirmed('一', 'TEXT')
  const second = socket.chatConfirmed('二', 'TEXT')
  assert.notEqual(ws.sent[0].requestId, ws.sent[1].requestId)
  const msg2 = { id: 2, sessionId: 9, senderRole: 'USER', msgType: 'TEXT', content: '二' }
  ws.onmessage({ data: JSON.stringify({ type: 'ACK', sessionId: 9, requestId: ws.sent[1].requestId, message: msg2 }) })
  assert.deepEqual(await second, msg2)
  const msg1 = { id: 1, sessionId: 9, senderRole: 'USER', msgType: 'TEXT', content: '一' }
  ws.onmessage({ data: JSON.stringify({ type: 'ACK', sessionId: 9, requestId: ws.sent[0].requestId, message: msg1 }) })
  assert.deepEqual(await first, msg1)
  socket.close()
})

test('ERROR 帧按 requestId 拒绝并带上服务端原因', async () => {
  const { socket, ws } = openSocket()
  const pending = socket.chatConfirmed('嗨', 'TEXT')
  socket.chatConfirmed('另一条', 'TEXT').catch(() => {})
  ws.onmessage({
    data: JSON.stringify({ type: 'ERROR', msg: '问诊已结束，会话已关闭', requestId: ws.sent[0].requestId })
  })
  await assert.rejects(pending, /问诊已结束/)
  socket.close()
})

test('连接断开时待确认的发送全部拒绝', async () => {
  const { socket, ws } = openSocket()
  const pending = socket.chatConfirmed('嗨', 'TEXT')
  ws.onclose({})
  await assert.rejects(pending, /连接已断开/)
  socket.close()
})

test('未同步或已关闭时拦截文字发送，保留待发送草稿', async () => {
  const p = panel()
  const sends = []
  behaviour = async (...args) => sends.push(args)
  p.onState('connect')
  p.draft.value = '复诊时间'
  await p.send()
  assert.deepEqual(toasts.at(-1), ['warning', '会话尚未就绪，请稍后重试；连接已终止时请刷新页面'])
  p.onFrame({ type: 'HISTORY', sessionId: 9, messages: [] })
  p.onFrame({ type: 'SESSION', sessionId: 9, status: 2 })
  await p.send()
  assert.deepEqual(toasts.at(-1), ['warning', '问诊已结束'])
  assert.deepEqual(sends, [])
  assert.equal(p.draft.value, '复诊时间')
})

test('重连会废弃上传中的图片，同一张图不会进入新连接', async () => {
  const { promise, resolve } = Promise.withResolvers()
  const uploads = []
  const sends = []
  behaviour = async (...args) => sends.push(args)
  const p = panel('admin', {
    uploadFile: (...args) => { uploads.push(args); return promise },
  })
  const file = new File(['image'], 'pet.png', { type: 'image/png' })
  await p.sendImageFile()
  const pending = p.sendImageFile(file)
  assert.equal(p.sendingImage.value, true)
  await p.sendImageFile(file)
  assert.deepEqual(uploads, [[file, 'admin']])

  p.openConsult()
  p.onFrame({ type: 'HISTORY', sessionId: 9, messages: [] })
  resolve({ url: '/api/uploads/pet.png' })
  await pending
  assert.equal(p.sendingImage.value, false)
  assert.deepEqual(sends, [])
})

test('同步错误终止初始化，已同步的业务错误保留会话', () => {
  const p = panel()
  const frame = { type: 'ERROR', sessionId: 9 }
  p.onFrame(frame)
  assert.deepEqual(toasts.at(-1), ['error', '发送失败'])
  assert.equal(p.historyReady.value, true)
  p.onState('connect')
  p.onFrame(frame)
  assert.deepEqual(toasts.at(-1), ['error', '会话同步失败，请刷新页面重试'])
  assert.equal(p.state.value, 'sync-failed')
  assert.equal(p.getSock(), null)
})

test('上传失败由请求层提示，结束会话后传完的图片不会发送', async () => {
  const { promise, resolve } = Promise.withResolvers()
  const file = new File(['image'], 'pet.png', { type: 'image/png' })
  let calls = 0
  const sends = []
  behaviour = async (...args) => sends.push(args)
  const p = panel('client', {
    uploadFile: async () => {
      if (++calls === 1) throw new Error('上传失败')
      return promise
    },
  })
  await p.sendImageFile(file)
  assert.equal(p.sendingImage.value, false)
  assert.deepEqual(toasts, [])

  const pending = p.sendImageFile(file)
  p.onFrame({ type: 'SESSION', sessionId: 9, status: 2 })
  resolve({ url: '/api/uploads/pet.png' })
  await pending
  assert.equal(p.sendingImage.value, false)
  assert.deepEqual(sends, [])
})

test('未读计数忽略重复帧，回执并入服务端记录，断线核对历史并清除隐藏图', async () => {
  const msg = (id, senderRole = 'DOCTOR') => ({id,sessionId:9,senderRole,msgType:'TEXT',content:'x'})
  let unread = 0, pending = 0, checked = 0, closed = 0, bottom = 0
  const p = panel('client', {
    onIncoming: () => unread++, canRead: () => false, onScrollBottom: () => bottom++,
    pending: () => { pending++; return () => pending-- },
    revalidate: async () => { checked++ },
    closeImageViewerFor: () => { closed++ },
    fetchMessages: async (sid,q) => {
      assert.equal(sid,9)
      return { records:q.afterId?[msg(7),msg(8)]:[msg(1),msg(2,'USER')], total:2 }
    }
  })
  const first = {type:'MSG',message:msg(1)}
  p.onFrame(first)
  p.onFrame(first)
  assert.equal(unread,1)
  assert.equal(bottom,0)
  behaviour = async () => msg(2,'USER')
  p.draft.value = 'x'
  const promise = p.send()
  assert.equal(p.draft.value,'')
  assert.equal(pending,1)
  await promise
  assert.equal(pending,0)
  assert.equal(bottom,1)
  p.onFrame({type:'MSG', message:{...msg(3),msgType:'IMAGE'}})
  assert.equal(p.rows.value.length,3)
  const before = closed
  p.onState('close')
  p.onState('connect')
  assert.equal(closed,before)
  p.onState('open')
  p.onFrame({type:'HISTORY',sessionId:9,messages:Array.from({length:20},(_,i)=>msg(i+8))})
  assert.equal(p.historyReady.value,false)
  p.onFrame({type:'MSG',message:msg(28)})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(p.historyReady.value,true)
  assert.equal(checked,1)
  assert.equal(closed,before+1)
  assert.deepEqual(p.rows.value.map(m=>m.id),[1,2,...Array.from({length:22},(_,i)=>i+7)])
  await p.retry('x','TEXT')
  assert.equal(p.rows.value.length,24)
  p.stop()
})

test('重验失败或重验中会话受到管理时拒绝回填', async () => {
  for (const stopped of [true,false]) {
    const p = panel('client',{revalidate:async()=>{throw Error('denied')}})
    const frame={type:'HISTORY',sessionId:9,messages:[{id:1, sessionId:9}]}
    p.onFrame(frame)
    p.onFrame(frame)
    if (stopped) p.onFrame({type:'MODERATION',sessionId:9,moderateStatus:1})
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(p.historyReady.value,false)
    if (stopped) assert.deepEqual(p.rows.value,[])
    else assert.equal(p.state.value,'sync-failed')
  }
})
