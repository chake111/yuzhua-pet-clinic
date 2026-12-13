import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addClinicDays,
  clinicDateToLocalDate,
  clinicNow,
  clinicToday,
  formatClinicDateTime,
  parseClinicTimestamp,
  weekdayLabel
} from '../src/utils/clinicTime.ts'
import {
  clinicAddress,
  dayLabel,
  maskPhone,
  money,
  paymentChannelName,
  since,
  slotEnded,
  visitTimeRange,
  toClock,
  toDate,
  toDateTime,
  today
} from '../src/utils/format.ts'
import {
  canSubmitPayment,
  computePayDeadlineMs,
  formatPayCountdown,
  isPayExpired,
  needPayment,
  remainingPaySeconds
} from '../src/domain/paymentDeadline.ts'
import {
  createConsultPanelController,
  prependConsultRecords
} from '../src/domain/consultPanelState.ts'
import {
  isCreateStatusOptionDisabled,
  isDoctorStoppedForSchedule,
  resolveScheduleSlotState
} from '../src/domain/scheduleFormRules.ts'
import { buildNoticePayload, validateNoticeDraft } from '../src/domain/noticeDraftRules.ts'

test('历史院址去除原有标签，支付与核账统一渠道名称', () => {
  assert.equal(clinicAddress('示例地址 · 中心路 1 号'), '中心路 1 号')
  assert.equal(clinicAddress('中心路 1 号 · 门诊楼'), '中心路 1 号 · 门诊楼')
  assert.equal(clinicAddress(null), '')
  assert.equal(paymentChannelName('MOCK'), '在线收银台')
  assert.equal(paymentChannelName('ALIPAY'), '支付宝')
  assert.equal(paymentChannelName('UNAVAILABLE'), '其他渠道')
})

test('支付倒计时与超时判定边界', () => {
  const pending = { status: 0, payStatus: 0, payDeadline: '2026-10-16 12:00:00' }
  const deadline = new Date('2026-10-16T12:00:00+08:00').getTime()


  assert.equal(needPayment(pending), true)
  assert.equal(needPayment(null), false)
  assert.equal(needPayment({ status: 1, payStatus: 0 }), false)
  assert.equal(canSubmitPayment(pending, deadline - 1), true)
  assert.equal(canSubmitPayment(pending, deadline), false)
  assert.equal(canSubmitPayment({ ...pending, payStatus: 1 }, deadline - 1), false)
  assert.equal(canSubmitPayment({ ...pending, payDeadline: null }, deadline - 1), false)
  assert.equal(canSubmitPayment({ ...pending, payDeadline: 'invalid' }, deadline - 1), false)
  assert.equal(isPayExpired(pending, deadline - 1), false)
  assert.equal(isPayExpired(pending, deadline), true)
  assert.equal(isPayExpired({ ...pending, payDeadline: null }, deadline), false)
  assert.equal(isPayExpired({ status: 1, payStatus: 0, payDeadline: '2026-10-16 12:00:00' }, deadline), false)
  assert.equal(remainingPaySeconds(pending, deadline - 65_000), 65)
  assert.equal(remainingPaySeconds(pending, deadline - 65_999), 65)
  assert.equal(remainingPaySeconds(pending, deadline - 500), 0)
  assert.equal(remainingPaySeconds(pending, deadline + 5_000), 0)
  assert.equal(remainingPaySeconds({ status: 1, payStatus: 0 }, deadline), 0)
  assert.equal(remainingPaySeconds({ ...pending, payDeadline: 'invalid' }, deadline), 0)
  assert.equal(formatPayCountdown(65_999), '01:05')
  assert.equal(formatPayCountdown(-1_000), '00:00')
  assert.equal(computePayDeadlineMs('2026-10-16 11:30:00', 30), deadline)
  assert.equal(computePayDeadlineMs(new Date('2026-10-16T11:30:00+08:00'), 30), deadline)
  assert.equal(Number.isNaN(computePayDeadlineMs('invalid', 30)), true)
})

test('显式时区的截止时间校验日历日期，同时保留低年份与大小写兼容', () => {
  for (const raw of ['2026-02-30T12:00Z', '2026-02-30t12:00Z', '1900-02-29T12:00+0800', '2024-04-31T23:30-03:30']) {
    assert.ok(Number.isNaN(parseClinicTimestamp(raw)), raw)
    assert.equal(canSubmitPayment({ status: 0, payStatus: 0, payDeadline: raw }, 0), false)
  }
  for (const raw of ['0099-01-01T00:00:00Z', '0000-02-29T23:59:00+0800', '2024-02-29t12:00:00Z']) {
    assert.equal(parseClinicTimestamp(raw), Date.parse(raw), raw)
  }
  assert.equal(addClinicDays('0099-12-31', 1), '0100-01-01')
  assert.equal(clinicDateToLocalDate('0099-01-01').getFullYear(), 99)
  assert.equal(weekdayLabel('0099-01-01'), '周四')
})

test('clinicTime 医院时区解析、午夜时钟与日期计算', () => {
  const expectedUtc = Date.UTC(2026, 9, 16, 4, 0, 0)
  assert.equal(parseClinicTimestamp('2026-10-16T04:00:00Z'), expectedUtc)
  assert.equal(parseClinicTimestamp('2026-10-16T12:00:00+08:00'), expectedUtc)
  assert.equal(parseClinicTimestamp('2026-10-16T12:00:00+0800'), expectedUtc)
  assert.equal(parseClinicTimestamp('2026-10-16 12:00:00'), expectedUtc)
  assert.equal(parseClinicTimestamp('2026-10-16T12:00:00'), expectedUtc)
  assert.equal(parseClinicTimestamp('2026-10-16'), Date.UTC(2026, 9, 15, 16, 0, 0))
  assert.equal(parseClinicTimestamp(new Date(expectedUtc)), expectedUtc)
  assert.equal(parseClinicTimestamp(expectedUtc), expectedUtc)
  assert.equal(Number.isNaN(parseClinicTimestamp('')), true)
  assert.equal(Number.isNaN(parseClinicTimestamp('2026-02-30')), true)
  assert.equal(Number.isNaN(parseClinicTimestamp('not-a-date')), true)
  assert.equal(Number.isNaN(parseClinicTimestamp(Number.NaN)), true)

  const midnight = Date.UTC(2026, 9, 16, 16, 5, 0)
  assert.deepEqual(clinicNow(midnight), { date: '2026-10-17', hhmm: '00:05' })
  assert.equal(clinicToday(midnight), '2026-10-17')

  assert.equal(addClinicDays('2026-10-31', 1), '2026-11-01')
  assert.equal(addClinicDays('2026-03-01', -1), '2026-02-28')
  assert.equal(addClinicDays('2024-02-29', 1), '2024-03-01')
  assert.equal(addClinicDays('invalid', 1), '')

  const localDate = clinicDateToLocalDate('2026-10-16')
  assert.equal(localDate.getFullYear(), 2026)
  assert.equal(localDate.getMonth(), 9)
  assert.equal(localDate.getDate(), 16)
  assert.equal(Number.isNaN(clinicDateToLocalDate('invalid').getTime()), true)

  assert.equal(formatClinicDateTime('2026-10-16T16:30:00Z', 'date'), '2026-10-17')
  assert.equal(formatClinicDateTime('2026-10-16T16:30:00Z', 'datetime'), '2026-10-17 00:30')
  assert.equal(formatClinicDateTime('2026-10-16T16:30:00Z', 'clock'), '00:30')
  assert.equal(formatClinicDateTime(null, 'datetime'), '')
  assert.equal(formatClinicDateTime('bad', 'clock'), '')

  assert.equal(weekdayLabel('2026-10-16'), '周五')
  assert.equal(weekdayLabel('2026-10-16', 'long'), '星期五')
  assert.equal(weekdayLabel('2026-02-30', 'short'), '')
  assert.equal(weekdayLabel(null), '')
})

test('format 全方法在跨时区与空/非法入参下的输出约定', () => {
  assert.equal(toDate('2026-10-16T16:30:00Z'), '2026-10-17')
  assert.equal(toDate(null), '')
  assert.equal(toDate('invalid'), '')

  assert.equal(toDateTime('2026-10-16T16:30:00Z'), '2026-10-17 00:30')
  assert.equal(toDateTime(null), '—')
  assert.equal(toDateTime('invalid'), '—')

  assert.equal(toClock('2026-10-16T16:30:00Z'), '00:30')
  assert.equal(toClock(undefined), '—')
  assert.equal(visitTimeRange('13:30:00', '17:30:00'), '13:30–17:30')
  assert.equal(visitTimeRange('13:30:00', undefined), '')
  assert.equal(visitTimeRange(undefined, '17:30:00'), '')
  assert.equal(toClock('invalid'), '—')

  const curToday = clinicToday()
  assert.equal(today(), curToday)
  assert.equal(dayLabel(curToday), '今天')
  assert.equal(dayLabel(addClinicDays(curToday, 1)), '明天')
  assert.equal(dayLabel('2026-10-16'), curToday === '2026-10-16' ? '今天' : '10月16日 周五')
  assert.equal(dayLabel(''), '')

  const nowMs = Date.now()
  assert.equal(since(null), '')
  assert.equal(since('invalid'), '')
  assert.equal(since(nowMs + 60_000), '刚刚')
  assert.equal(since(nowMs - 5 * 60_000), '5 分钟前')
  assert.equal(since(nowMs - 3 * 3600_000), '3 小时前')
  assert.equal(since(nowMs - 2 * 86400_000), toDate(nowMs - 2 * 86400_000))

  assert.equal(money(12.5), '¥ 12.50')
  assert.equal(maskPhone('13800138000'), '138****8000')
  assert.equal(maskPhone(null), '—')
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
