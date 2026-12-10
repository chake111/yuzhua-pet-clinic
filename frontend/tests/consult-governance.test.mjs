import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import * as viewer from '../src/utils/imageViewer.ts'
import {
  createConsultPanelController,
  resolveChatEmptyView,
  resolvePreviewOwner
} from '../src/domain/consultPanelState.ts'
import { buildPreviewPayload, normalizeGalleryImages } from '../src/utils/imageGalleryState.ts'

function panel(kind = 'client', previewOwner = null, doc = null, closed = false, overrides = {}) {
  let reads = 0
  let attempts = 0
  let writable = true
  const events = []
  const toDateTime = (value) => value || ''
  const ctrl = createConsultPanelController({
    getProps: () => ({ sessionId: 9, kind, closed, previewOwner, peerLabel: '医生', doctorId: null }),
    emit: (...args) => events.push(args),
    notify: { error() {}, warning() {}, success() {} },
    uploadFile: async () => ({ url: '/api/uploads/sent.png' }),
    fetchMessages: async () => ({ records: [], total: 0 }),
    createSocket: () => ({
      connect() {},
      close() {},
      chatConfirmed: async () => ({}),
      read() {
        attempts++
        if (!writable) return false
        reads++
        return true
      }
    }),
    openImageViewer: viewer.openImageViewer,
    closeImageViewerFor: viewer.closeImageViewerFor,
    toDateTime,
    getDoc: () => doc ?? undefined,
    ...overrides
  })

  ctrl.mount()
  return {
    ...ctrl,
    events,
    reads: () => reads,
    readAttempts: () => attempts,
    setReadWritable: (value) => { writable = value }
  }
}

function fakeDocument(visibilityState = 'visible') {
  const listeners = new Set()
  return {
    visibilityState,
    addEventListener(type, fn) { if (type === 'visibilitychange') listeners.add(fn) },
    removeEventListener(type, fn) { if (type === 'visibilitychange') listeners.delete(fn) },
    get listenerCount() { return listeners.size },
    fire(next) {
      this.visibilityState = next
      for (const fn of [...listeners]) fn()
    }
  }
}

function openSymptomGallery(previewOwner) {
  const urls = normalizeGalleryImages(['/symptom-1.png', '/symptom-2.png'])
  const payload = buildPreviewPayload(urls, 0, previewOwner, '症状照片', [])
  viewer.openImageViewer(payload.urls, payload.index, payload.options)
}

const image = (id, url = `/test-${id}.png`) => ({ id, sessionId: 9, senderRole: 'DOCTOR', msgType: 'IMAGE', content: url })
const history = (p, messages) => p.onFrame({ type: 'HISTORY', sessionId: 9, messages })
const hide = (p, id) => p.onFrame({ type: 'MESSAGE_VISIBILITY', sessionId: 9, messageId: id, hidden: 1 })
const restore = (p, message) => p.onFrame({ type: 'MESSAGE_VISIBILITY', sessionId: 9, messageId: message.id, hidden: 0, message })

beforeEach(() => {
  viewer.closeImageViewer()
})

after(() => {
  viewer.closeImageViewer()
})

test('屏蔽当前图片关闭预览并清理切换列表', () => {
  const p = panel()
  history(p, [image(1), image(2)])
  p.openShot(image(1))
  hide(p, 1)
  assert.equal(viewer.imageViewer.open, false)
  assert.deepEqual([...viewer.imageViewer.urls], [])
})

test('屏蔽整场会话清理该面板预览', () => {
  const p = panel()
  history(p, [image(1)])
  p.openShot(image(1))
  p.onFrame({ type: 'MODERATION', sessionId: 9, moderateStatus: 2 })
  assert.equal(viewer.imageViewer.open, false)
  assert.deepEqual([...viewer.imageViewer.urls], [])
})

for (const kind of ['client', 'admin']) {
  test(`${kind}：会话处置和离开页面清理症状照片，保留其他会话预览`, () => {
    const owner = resolvePreviewOwner(kind, 9)
    for (const status of [1, 2]) {
      const p = panel(kind, owner)
      openSymptomGallery(owner)
      assert.equal(viewer.imageViewer.open, true)
      p.onFrame({ type: 'MODERATION', sessionId: 9, moderateStatus: status })
      assert.equal(viewer.imageViewer.open, false)
      assert.deepEqual([...viewer.imageViewer.urls], [])
    }
    const p = panel(kind, owner)
    openSymptomGallery(owner)
    p.unmount()
    assert.equal(viewer.imageViewer.open, false)
    openSymptomGallery(resolvePreviewOwner(kind, 999))
    p.onFrame({ type: 'MODERATION', sessionId: 9, moderateStatus: 2 })
    assert.equal(viewer.imageViewer.open, true)
  })
}

test('屏蔽非当前图片后切换列表清除该图片', () => {
  const p = panel()
  history(p, [image(1), image(2)])
  p.openShot(image(1))
  hide(p, 2)
  assert.ok(!viewer.imageViewer.urls.includes(image(2).content))
})

test('治理当前面板时保留其他来源的预览', () => {
  const p = panel()
  viewer.openImageViewer(['/unrelated.png'])
  hide(p, 1)
  assert.equal(viewer.imageViewer.open, true)
  assert.deepEqual([...viewer.imageViewer.urls], ['/unrelated.png'])
})

test('断线期间恢复的消息随新连接历史显示', () => {
  const p = panel()
  history(p, [image(1)])
  hide(p, 1)
  p.onState('close')
  p.onState('connect')
  p.onState('open')
  history(p, [image(1)])
  assert.deepEqual(p.rows.value.map((m) => m.id), [1])
})

test('新连接同步期间屏蔽事件继续过滤随后到达的旧快照', () => {
  const p = panel()
  p.onState('connect')
  p.onState('open')
  hide(p, 1)
  history(p, [image(1), image(2)])
  assert.deepEqual(p.rows.value.map((m) => m.id), [2])
})

test('双方在线恢复对方消息发送READ，恢复本人消息不发送', () => {
  for (const kind of ['client', 'admin']) {
    const p = panel(kind)
    history(p, [])
    const before = p.reads()
    restore(p, { ...image(1), senderRole: kind === 'client' ? 'DOCTOR' : 'USER', isRead: 0 })
    assert.equal(p.reads(), before + 1)
    restore(p, { ...image(2), senderRole: kind === 'client' ? 'USER' : 'DOCTOR', isRead: 0 })
    assert.equal(p.reads(), before + 1)
  }
})

test('同步期间恢复的消息在历史就绪后确认已读', () => {
  const p = panel()
  restore(p, image(1))
  assert.equal(p.reads(), 0)
  history(p, [])
  assert.equal(p.reads(), 1)
  assert.deepEqual(p.rows.value.map((m) => m.id), [1])
})

test('页面不可见时收到对侧消息不标已读，切回可见才补标', () => {
  const p = panel()
  history(p, [])
  const before = p.reads()
  p.pageVisible.value = false
  p.onFrame({ type: 'MSG', sessionId: 9, message: { ...image(1), senderRole: 'DOCTOR', msgType: 'TEXT', content: '在吗' } })
  assert.equal(p.reads(), before, '不可见页面上收到消息不应标已读')
  p.pageVisible.value = true
  p.markReadIfSeen()
  assert.equal(p.reads(), before + 1)
})

test('onState(error) 不清 historyReady，已读不会被永久卡住', () => {
  const p = panel()
  p.onState('open')
  history(p, [])
  assert.equal(p.historyReady.value, true)
  const before = p.reads()
  p.onState('error')
  assert.equal(p.historyReady.value, true, 'error 状态不应清掉 historyReady')
  p.onFrame({ type: 'MSG', sessionId: 9, message: { ...image(1), senderRole: 'DOCTOR', msgType: 'TEXT', content: '还能收到' } })
  assert.equal(p.reads(), before + 1, 'error 之后仍应能标已读')
})

test('historyReady 是 read 的前置门：断线期间根本不尝试发，重连后由 HISTORY 补上', () => {
  const p = panel()
  p.onState('open')
  history(p, [])
  const sent = p.reads()
  const tried = p.readAttempts()

  p.setReadWritable(false)
  p.onState('close')
  p.onState('connect')
  p.markReadIfSeen()
  assert.equal(p.readAttempts(), tried, '断线期间不应尝试发 READ')
  assert.equal(p.reads(), sent, '断线期间没有发出去')

  p.setReadWritable(true)
  p.onState('open')
  assert.equal(p.readAttempts(), tried, 'open 本身不尝试，等服务端 HISTORY')
  assert.equal(p.reads(), sent, 'open 本身不补发')

  history(p, [])
  assert.equal(p.reads(), sent + 1, '重连后的 HISTORY 发一次 READ')
})

test('visibilitychange 真的接线：挂 1 次、卸载解 1 次、切回前台补发 READ', () => {
  const doc = fakeDocument('hidden')
  const p = panel('client', null, doc)
  assert.equal(doc.listenerCount, 1, `应只挂一个 visibilitychange 监听，实际 ${doc.listenerCount}`)
  const before = p.reads()
  history(p, [])
  assert.equal(p.reads(), before, '初始不可见时 HISTORY 不应触发 READ')
  assert.equal(p.pageVisible.value, false, '初始值应取自 document.visibilityState')

  doc.fire('visible')
  assert.equal(p.pageVisible.value, true)
  assert.equal(p.reads(), before + 1, '切回前台应补发一次 READ')

  p.unmount()
  assert.equal(doc.listenerCount, 0, `卸载后应解绑，实际还剩 ${doc.listenerCount}`)
})

test('在线与结束状态更新符合预期', () => {
  const p = panel()
  assert.equal(p.online.value, false)
  p.onState('open')
  history(p, [])
  assert.equal(p.online.value, false)
  p.onFrame({ type: 'PRESENCE', sessionId: 9, doctorOnline: true })
  assert.equal(p.online.value, true)
  p.onState('close')
  assert.equal(p.online.value, false)
  p.onState('open')
  history(p, [])
  p.onFrame({ type: 'PRESENCE', sessionId: 9, doctorOnline: true })
  assert.equal(p.online.value, true)
  p.onFrame({ type: 'SESSION', sessionId: 9, status: 2 })
  assert.equal(p.isRoomClosed(), true)
  assert.equal(p.moderated.value, false)
})

test('resolveChatEmptyView 覆盖全部 7 种连接状态、空区与终态边界', () => {
  for (const state of ['connect', 'open', 'close', 'error']) {
    assert.equal(resolveChatEmptyView(state, false, 0, false), 'skeleton')
    assert.equal(resolveChatEmptyView(state, true, 0, false), 'empty')
    assert.equal(resolveChatEmptyView(state, false, 0, true), 'none')
    assert.equal(resolveChatEmptyView(state, true, 0, true), 'none')
    assert.equal(resolveChatEmptyView(state, false, 2, false), 'none')
    assert.equal(resolveChatEmptyView(state, true, 2, false), 'none')
  }
  for (const state of ['replaced', 'failed', 'sync-failed']) {
    assert.equal(resolveChatEmptyView(state, false, 0, false), 'none')
    assert.equal(resolveChatEmptyView(state, true, 0, false), 'none')
    assert.equal(resolveChatEmptyView(state, false, 1, false), 'none')
    assert.equal(resolveChatEmptyView(state, true, 1, false), 'none')
    assert.equal(resolveChatEmptyView(state, false, 0, true), 'none')
  }
})

test('正常已结束会话在 HISTORY 到达前返回 skeleton，到达后返回 empty 且不置 moderated', () => {
  const p = panel('client', null, null, true)
  assert.equal(p.isRoomClosed(), true)
  assert.equal(p.moderated.value, false)
  assert.equal(resolveChatEmptyView(p.state.value, p.historyReady.value, p.rows.value.length, p.moderated.value), 'skeleton')
  p.onState('open')
  assert.equal(resolveChatEmptyView(p.state.value, p.historyReady.value, p.rows.value.length, p.moderated.value), 'skeleton')
  history(p, [])
  assert.equal(p.moderated.value, false)
  assert.equal(resolveChatEmptyView(p.state.value, p.historyReady.value, p.rows.value.length, p.moderated.value), 'empty')
})

test('MODERATION 帧仅在 shouldStop 时置 moderated 并在 openConsult 时复位', () => {
  const p = panel()
  p.onState('open')
  history(p, [])
  p.onFrame({ type: 'MODERATION', sessionId: 9, moderateStatus: 0 })
  assert.equal(p.moderated.value, false)
  assert.equal(resolveChatEmptyView(p.state.value, p.historyReady.value, p.rows.value.length, p.moderated.value), 'empty')

  for (const status of [1, 2]) {
    const target = panel()
    target.onState('open')
    history(target, [image(1)])
    target.onFrame({ type: 'MODERATION', sessionId: 9, moderateStatus: status })
    assert.equal(target.moderated.value, true)
    assert.equal(target.rows.value.length, 0)
    assert.equal(target.historyReady.value, false)
    assert.equal(
      resolveChatEmptyView(target.state.value, target.historyReady.value, target.rows.value.length, target.moderated.value),
      'none'
    )
    target.openConsult()
    assert.equal(target.moderated.value, false)
    assert.equal(
      resolveChatEmptyView(target.state.value, target.historyReady.value, target.rows.value.length, target.moderated.value),
      'skeleton'
    )
  }
})

test('已有消息时重连或终态保留消息，零消息进入终态不显示骨架或空态', () => {
  const loaded = panel()
  loaded.onState('open')
  history(loaded, [image(1)])
  for (const nextState of ['close', 'connect', 'failed', 'replaced']) {
    loaded.onState(nextState)
    assert.equal(loaded.rows.value.length, 1)
    assert.equal(
      resolveChatEmptyView(loaded.state.value, loaded.historyReady.value, loaded.rows.value.length, loaded.moderated.value),
      'none'
    )
  }

  const syncFailed = panel()
  syncFailed.onState('open')
  syncFailed.onFrame({ type: 'ERROR', sessionId: 9, msg: '同步异常' })
  assert.equal(syncFailed.state.value, 'sync-failed')
  assert.equal(
    resolveChatEmptyView(
      syncFailed.state.value,
      syncFailed.historyReady.value,
      syncFailed.rows.value.length,
      syncFailed.moderated.value
    ),
    'none'
  )

  for (const terminal of ['failed', 'replaced']) {
    const empty = panel()
    empty.onState(terminal)
    assert.equal(
      resolveChatEmptyView(empty.state.value, empty.historyReady.value, empty.rows.value.length, empty.moderated.value),
      'none'
    )
  }
})

test('已读回执只接受当前会话的对侧角色与完整有效批次', () => {
  const p = panel()
  const own = { ...image(2), senderRole: 'USER', isRead: 0 }
  history(p, [{ ...image(1), isRead: 0 }, own])
  const receipt = { type: 'READ', sessionId: 9, role: 'DOCTOR' }
  for (const invalid of [
    { sessionId: 10, readMessageIds: [2] },
    { sessionId: undefined, readMessageIds: [2] },
    { role: 'USER', readMessageIds: [2] },
    { readMessageIds: '2' },
    ...[0, 1.5, '3', Number.MAX_SAFE_INTEGER + 1].map((id) => ({ readMessageIds: [2, id] })),
    { readMessageIds: [...Array(201).keys()].map((id) => id + 2) },
  ]) {
    p.onFrame({ ...receipt, ...invalid })
    assert.equal(p.rows.value[1].isRead, 0)
  }
  p.onFrame({ ...receipt, readMessageIds: [...Array(200).keys()].map((id) => id + 1) })
  assert.deepEqual(p.rows.value.map((row) => row.isRead), [0, 1])

  p.onState('connect')
  history(p, [own])
  assert.equal(p.rows.value[0].isRead, 1)
  p.openConsult()
  history(p, [own])
  assert.equal(p.rows.value[0].isRead, 0)
})

test('会话历史分页按最早 ID 查询，恢复滚动锚点并防止重叠请求', async () => {
  const requests = []
  const anchors = []
  const { promise, resolve } = Promise.withResolvers()
  const p = panel('client', null, null, false, {
    fetchMessages: (...args) => { requests.push(args); return promise },
    getScrollMetrics: () => ({ height: 630, top: 21 }),
    restoreScrollAnchor: (...args) => anchors.push(args),
  })
  await p.loadEarlier()
  assert.deepEqual(requests, [])

  history(p, Array.from({ length: 20 }, (_, i) => image(i + 10)))
  assert.equal(p.hasMore.value, true)
  const first = p.loadEarlier()
  assert.equal(p.loadingMore.value, true)
  await p.loadEarlier()
  assert.deepEqual(requests, [[9, { pageNum: 1, pageSize: 20, beforeId: 10 }]])

  resolve({ records: [image(9), image(8)], total: 2 })
  await first
  assert.deepEqual(p.rows.value.slice(0, 3).map((msg) => msg.id), [8, 9, 10])
  assert.deepEqual(anchors, [[630, 21]])
  assert.equal(p.hasMore.value, false)
  assert.equal(p.loadingMore.value, false)
  await p.loadEarlier()
  assert.equal(requests.length, 1)
})

test('历史分页失败保留游标，重连后丢弃上一连接的响应', async () => {
  const { promise, resolve } = Promise.withResolvers()
  const anchors = []
  let calls = 0
  const p = panel('client', null, null, false, {
    fetchMessages: async () => {
      if (++calls === 1) throw new Error('分页失败')
      return promise
    },
    restoreScrollAnchor: (...args) => anchors.push(args),
  })
  const current = Array.from({ length: 20 }, (_, i) => image(i + 10))
  history(p, current)
  await p.loadEarlier()
  assert.equal(p.rows.value[0].id, 10)
  assert.equal(p.hasMore.value, true)
  assert.equal(p.loadingMore.value, false)

  const pending = p.loadEarlier()
  p.onState('connect')
  assert.equal(p.loadingMore.value, false)
  history(p, [image(40)])
  resolve({ records: [image(9)], total: 2 })
  await pending
  assert.deepEqual(p.rows.value.map((msg) => msg.id), [40])
  assert.deepEqual(anchors, [])
})

test('消息按会话过滤，已结束帧保留最后一条消息和事件 payload', () => {
  const p = panel()
  const otherSession = { ...image(40), sessionId: 10 }
  p.onFrame({ type: 'MSG', sessionId: 9, message: otherSession })
  p.onFrame({ type: 'MSG', sessionId: 10, message: image(41) })
  p.onFrame({ type: 'MSG', sessionId: 9, message: null })
  const own = { ...image(42), senderRole: 'USER' }
  p.onFrame({ type: 'MSG', sessionId: 9, message: own })
  history(p, [])
  assert.deepEqual(p.rows.value.map((msg) => msg.id), [42])
  assert.equal(p.reads(), 1)

  p.onFrame({ type: 'MSG', sessionId: 9, message: { ...own, id: 43 } })
  assert.equal(p.reads(), 1)
  const state = { type: 'SESSION', sessionId: 9, status: 1 }
  p.onFrame(state)
  assert.equal(p.serverClosed.value, false)
  const ended = { ...state, status: 2, message: image(44) }
  p.onFrame(ended)
  assert.equal(p.serverClosed.value, true)
  assert.deepEqual(p.rows.value.map((msg) => msg.id), [42, 43, 44])
  assert.deepEqual(p.events, [['statusChanged', state], ['statusChanged', ended]])
})

test('问诊预览仅收集图片，使用发件人和会话归属展示说明', () => {
  const calls = []
  const owner = resolvePreviewOwner('admin', 9)
  const p = panel('admin', owner, null, false, {
    toDateTime: (value) => `时间(${value})`,
    openImageViewer: (...args) => calls.push(args),
  })
  assert.equal(owner, 'admin:consult:9')
  history(p, [
    { ...image(1), senderName: '', createTime: '10:00' },
    { ...image(2), msgType: 'TEXT', content: '文字' },
    { ...image(3), senderRole: 'USER', senderName: '张三', createTime: '10:02' },
    { ...image(4), senderRole: 'USER', createTime: '10:03' },
  ])
  p.openShot(image(2))
  p.openShot(image(99))
  assert.deepEqual(calls, [])
  p.openShot(image(3))
  assert.deepEqual(calls, [[['/test-1.png', '/test-3.png', '/test-4.png'], 1, {
    title: '问诊患部照片',
    owner,
    captions: ['我 发送于 时间(10:00)', '张三 发送于 时间(10:02)', '医生 发送于 时间(10:03)'],
  }]])
})

test('切换会话复位旧连接与视图状态，随后只连接新会话', () => {
  let sessionId = 9
  const connections = []
  const closed = []
  const preview = []
  const owner = resolvePreviewOwner('client', 9)
  const p = panel('client', owner, null, false, {
    getProps: () => ({ sessionId, kind: 'client', previewOwner: owner, closed: false }),
    closeImageViewerFor: (id) => preview.push(id),
    createSocket: ({ kind }) => {
      const slot = connections.length
      return {
        connect: (id) => connections.push([kind, id]),
        close: () => closed.push(slot),
        read: () => true,
      }
    },
  })
  p.onState('open')
  history(p, Array.from({ length: 20 }, (_, i) => image(i + 1)))
  p.onFrame({ type: 'PRESENCE', sessionId: 9, doctorOnline: true })
  p.onFrame({ type: 'SESSION', sessionId: 9, status: 2 })
  p.draft.value = '旧草稿'
  p.suggestOpen.value = true
  p.suggestNote.value = '旧建议'
  sessionId = 10
  p.openConsult()
  assert.deepEqual(closed, [0])
  assert.deepEqual(connections, [['client', 9], ['client', 10]])
  assert.deepEqual(preview, [owner, owner])
  assert.equal(p.serverClosed.value, false)
  assert.equal(p.online.value, false)
  assert.equal(p.hasMore.value, false)
  assert.equal(p.historyReady.value, false)
  assert.equal(p.state.value, 'connect')
  assert.equal(p.draft.value, '')
  assert.equal(p.suggestOpen.value, false)
  assert.equal(p.suggestNote.value, '')
  assert.deepEqual(p.rows.value, [])

  sessionId = 0
  p.openConsult()
  assert.deepEqual(closed, [0, 1])
  assert.equal(connections.length, 2)
  assert.equal(p.getSock(), null)
})
