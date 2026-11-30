import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canPay, slotEnded } from '../src/utils/format.ts'
import {
  canSubmitPayment,
  computePayDeadlineMs,
  formatPayCountdown,
  isPayExpired,
  needPayment,
  remainingPaySeconds
} from '../src/utils/paymentDeadline.ts'
import {
  createConsultPanelController,
  prependConsultRecords
} from '../src/utils/consultPanelState.ts'
import {
  isCreateStatusOptionDisabled,
  isDoctorStoppedForSchedule,
  resolveScheduleSlotState
} from '../src/utils/scheduleFormRules.ts'
import { buildNoticePayload, validateNoticeDraft } from '../src/utils/noticeDraftRules.ts'

test('支付倒计时与超时判定边界', () => {
  const pending = { status: 0, payStatus: 0, payDeadline: '2026-10-16 12:00:00' }
  const deadline = new Date('2026-10-16T12:00:00').getTime()

  assert.equal(canPay(pending, deadline - 1), true)
  assert.equal(canPay(pending, deadline), false)
  assert.equal(canPay({ ...pending, payStatus: 1 }, deadline - 1), false)
  assert.equal(canPay({ ...pending, payDeadline: null }, deadline - 1), false)

  assert.equal(needPayment(pending), true)
  assert.equal(canSubmitPayment(pending, deadline - 1), true)
  assert.equal(canSubmitPayment(pending, deadline), false)
  assert.equal(isPayExpired(pending, deadline - 1), false)
  assert.equal(isPayExpired(pending, deadline), true)
  assert.equal(isPayExpired({ ...pending, payDeadline: null }, deadline), false)
  assert.equal(remainingPaySeconds(pending, deadline - 65_000), 65)
  assert.equal(formatPayCountdown(65_000), '01:05')
  assert.equal(computePayDeadlineMs('2026-10-16 11:30:00', 30), deadline)
})

function createAdminPanel() {
  const warnings = []
  const successes = []
  const errors = []
  let resolveSend
  let rejectSend
  let sendCount = 0

  class StubSocket {
    close() {}
    read() {}
    connect() {}
    chatConfirmed() {
      sendCount++
      return new Promise((resolve, reject) => {
        resolveSend = resolve
        rejectSend = reject
      })
    }
  }

  const panel = createConsultPanelController({
    getProps: () => ({
      sessionId: 9,
      kind: 'admin',
      closed: false,
      peerLabel: '宠物主人',
      previewOwner: 'admin:consult:9',
      doctorId: null
    }),
    emit: () => {},
    notify: {
      warning: (s) => warnings.push(s),
      success: (s) => successes.push(s),
      error: (s) => errors.push(s)
    },
    uploadFile: async () => ({ url: '/api/uploads/test.png' }),
    fetchMessages: async () => ({ records: [], total: 0 }),
    createSocket: () => new StubSocket(),
    openImageViewer: () => {},
    closeImageViewerFor: () => {},
    toDateTime: (v) => v || ''
  })

  return {
    panel,
    successes,
    getSendCount: () => sendCount,
    resolveSend: (val) => resolveSend(val),
    rejectSend: (err) => rejectSend(err)
  }
}

test('问诊面板治理过滤与旧快照防回流', () => {
  const { panel } = createAdminPanel()

  panel.openConsult()
  panel.onFrame({ type: 'HISTORY', sessionId: 9, messages: [{ id: 1, msgType: 'TEXT', content: '原内容' }] })
  panel.onFrame({ type: 'PRESENCE', sessionId: 9, doctorOnline: true })
  assert.equal(panel.online.value, true)
  panel.onFrame({ type: 'MESSAGE_VISIBILITY', sessionId: 9, messageId: 1, hidden: 1 })
  assert.equal(panel.rows.value.length, 0)
  // 原因: 治理事件先到、旧快照后到时，屏蔽内容仍不能回到页面
  panel.onFrame({ type: 'HISTORY', sessionId: 9, messages: [{ id: 1, content: '旧快照' }] })
  assert.equal(panel.rows.value.length, 0)
  panel.onFrame({ type: 'MESSAGE_VISIBILITY', sessionId: 9, messageId: 1, hidden: 0, message: { id: 1, sessionId: 9, content: '已恢复' } })
  assert.equal(panel.rows.value[0].content, '已恢复')
})

test('问诊面板建议发送与关闭/处置态行为', async () => {
  const { panel, successes, getSendCount, resolveSend, rejectSend } = createAdminPanel()

  panel.openConsult()
  panel.onFrame({ type: 'HISTORY', sessionId: 9, messages: [] })
  panel.suggestOpen.value = true
  panel.suggestNote.value = '保留附言'
  const failedSend = panel.suggest()
  assert.equal(panel.suggesting.value, true)
  assert.equal(successes.length, 0)
  assert.equal(panel.suggestNote.value, '保留附言')
  rejectSend(new Error('服务端拒绝'))
  await failedSend
  assert.equal(panel.suggestNote.value, '保留附言')
  assert.equal(successes.length, 0)

  const savedSend = panel.suggest()
  resolveSend({ id: 2 })
  await savedSend
  assert.equal(panel.suggestNote.value, '')
  assert.equal(successes.length, 1)

  panel.suggestOpen.value = true
  panel.suggestNote.value = '关闭时输入'
  panel.onFrame({ type: 'SESSION', sessionId: 9, status: 2 })
  assert.equal(panel.isRoomClosed(), true)
  await panel.suggest()
  assert.equal(getSendCount(), 2)

  panel.draft.value = '关闭后文字'
  await panel.send()
  assert.equal(panel.draft.value, '关闭后文字')
  panel.onFrame({ type: 'MODERATION', sessionId: 9, moderateStatus: 2 })
  assert.equal(panel.rows.value.length, 0)
  assert.equal(panel.historyReady.value, false)
})

test('后台历史消息前插保持正序且排班停诊与可用状态正确', () => {
  const firstPageDesc = Array.from({ length: 100 }, (_, i) => ({ id: 105 - i }))
  const earlierDesc = Array.from({ length: 5 }, (_, i) => ({ id: 5 - i }))
  const initialMsgs = prependConsultRecords([], firstPageDesc)
  const mergedMsgs = prependConsultRecords(initialMsgs, earlierDesc)
  assert.deepEqual(mergedMsgs.map((m) => m.id), Array.from({ length: 105 }, (_, i) => i + 1))

  const editingSlot = { id: 1, doctorId: 1, doctorAvailable: false, status: 0 }
  const doctorStopped = isDoctorStoppedForSchedule(1, editingSlot, [])
  assert.equal(doctorStopped, true)
  assert.equal(isCreateStatusOptionDisabled(1, doctorStopped), true)
  assert.equal(isCreateStatusOptionDisabled(0, doctorStopped), false)
  assert.equal(isCreateStatusOptionDisabled(1, false), false)

  const nowClock = { date: '2026-10-16', hhmm: '12:00' }
  assert.equal(resolveScheduleSlotState({ doctorAvailable: false, status: 1, remainNum: 2 }, nowClock, slotEnded).label, '已停诊')
  assert.equal(resolveScheduleSlotState({ status: 1, remainNum: 2, workDate: '2026-10-15', endTime: '12:00:00' }, nowClock, slotEnded).label, '已结束')
  assert.equal(resolveScheduleSlotState({ status: 1, remainNum: 2, workDate: '2026-10-17', endTime: '12:00:00' }, nowClock, slotEnded).label, '可预约')
  assert.equal(resolveScheduleSlotState({ status: 1, remainNum: 0, workDate: '2026-10-17', endTime: '12:00:00' }, nowClock, slotEnded).label, '已约满')
})

test('公告草稿校验与白名单负载构造', () => {
  assert.equal(validateNoticeDraft({ title: '标题', status: 0, content: '' }), null)
  assert.equal(validateNoticeDraft({ title: '标题', status: 1, content: '   ' }), '请填写正文')
  assert.equal(validateNoticeDraft({ title: '标题', status: 1, content: '正文' }), null)
  assert.equal(validateNoticeDraft({ title: '  ', status: 0, content: '' }), '请填写标题')
  const cleanedNotice = buildNoticePayload({ title: ' 标题 ', content: '正文', viewCount: 99, createTime: 'x' })
  assert.equal(cleanedNotice.title, '标题')
  assert.equal('viewCount' in cleanedNotice, false)
})
