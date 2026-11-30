import assert from 'node:assert/strict'
import * as viewer from '../src/utils/imageViewer.ts'
import {
  createConsultPanelController,
  resolveChatEmptyView,
  resolvePreviewOwner
} from '../src/utils/consultPanelState.ts'
import { buildPreviewPayload, normalizeGalleryImages } from '../src/utils/imageGalleryState.ts'

function panel(kind = 'client', previewOwner = null, doc = null, closed = false) {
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
    getDoc: () => doc ?? undefined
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

const failures = []
async function check(name, action) {
  try {
    viewer.closeImageViewer()
    await action()
    console.log('PASS', name)
  } catch (error) {
    failures.push(name)
    console.error('FAIL', name, error.message)
  }
}

await check('屏蔽当前图片关闭预览并清理切换列表', () => {
  const p = panel()
  history(p, [image(1), image(2)])
  p.openShot(image(1))
  hide(p, 1)
  assert.equal(viewer.imageViewer.open, false)
  assert.deepEqual([...viewer.imageViewer.urls], [])
})

await check('屏蔽整场会话清理该面板预览', () => {
  const p = panel()
  history(p, [image(1)])
  p.openShot(image(1))
  p.onFrame({ type: 'MODERATION', sessionId: 9, moderateStatus: 2 })
  assert.equal(viewer.imageViewer.open, false)
  assert.deepEqual([...viewer.imageViewer.urls], [])
})

for (const kind of ['client', 'admin']) {
  await check(`${kind}：会话处置和离开页面清理症状照片，保留其他会话预览`, () => {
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

await check('屏蔽非当前图片后切换列表清除该图片', () => {
  const p = panel()
  history(p, [image(1), image(2)])
  p.openShot(image(1))
  hide(p, 2)
  assert.ok(!viewer.imageViewer.urls.includes(image(2).content))
})

await check('治理当前面板时保留其他来源的预览', () => {
  const p = panel()
  viewer.openImageViewer(['/unrelated.png'])
  hide(p, 1)
  assert.equal(viewer.imageViewer.open, true)
  assert.deepEqual([...viewer.imageViewer.urls], ['/unrelated.png'])
})

await check('断线期间恢复的消息随新连接历史显示', () => {
  const p = panel()
  history(p, [image(1)])
  hide(p, 1)
  p.onState('close')
  p.onState('connect')
  p.onState('open')
  history(p, [image(1)])
  assert.deepEqual(p.rows.value.map((m) => m.id), [1])
})

await check('新连接同步期间屏蔽事件继续过滤随后到达的旧快照', () => {
  const p = panel()
  p.onState('connect')
  p.onState('open')
  hide(p, 1)
  history(p, [image(1), image(2)])
  assert.deepEqual(p.rows.value.map((m) => m.id), [2])
})

await check('双方在线恢复对方消息发送READ，恢复本人消息不发送', () => {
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

await check('同步期间恢复的消息在历史就绪后确认已读', () => {
  const p = panel()
  restore(p, image(1))
  assert.equal(p.reads(), 0)
  history(p, [])
  assert.equal(p.reads(), 1)
  assert.deepEqual(p.rows.value.map((m) => m.id), [1])
})

await check('页面不可见时收到对侧消息不标已读，切回可见才补标', () => {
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

await check('onState(error) 不清 historyReady，已读不会被永久卡住', () => {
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

await check('historyReady 是 read 的前置门：断线期间根本不尝试发，重连后由 HISTORY 补上', () => {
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

await check('visibilitychange 真的接线：挂 1 次、卸载解 1 次、切回前台补发 READ', () => {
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

await check('在线与结束状态更新符合预期', () => {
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

await check('resolveChatEmptyView 覆盖全部 7 种连接状态、空区与终态边界', () => {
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

await check('正常已结束会话在 HISTORY 到达前返回 skeleton，到达后返回 empty 且不置 moderated', () => {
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

await check('MODERATION 帧仅在 shouldStop 时置 moderated 并在 openConsult 时复位', () => {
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

await check('已有消息时重连或终态保留消息，零消息进入终态不显示骨架或空态', () => {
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

viewer.closeImageViewer()
assert.deepEqual(failures, [], '问诊治理回归失败')
