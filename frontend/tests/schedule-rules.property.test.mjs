import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import {
  bookedSlotCount,
  computeMinTotalNum,
  getPeriodError,
  getPeriodRange,
  isPeriodRangeValid,
  nextAvailablePeriod
} from '../src/domain/scheduleFormRules.ts'
import {
  canSubmitPayment,
  computePayDeadlineMs,
  formatPayCountdown,
  isPayExpired,
  parsePayDeadlineMs,
  remainingPaySeconds
} from '../src/domain/paymentDeadline.ts'
import { pbtOptions } from './helpers/pbt.mjs'

const pad2 = (n) => String(n).padStart(2, '0')
const timeArb = fc
  .record({
    hour: fc.integer({ min: 7, max: 23 }),
    minute: fc.integer({ min: 0, max: 59 }),
    second: fc.constantFrom(0, 30)
  })
  .map(({ hour, minute, second }) => `${pad2(hour)}:${pad2(minute)}:${pad2(second)}`)

const resolveLabel = (period) => ['', '上午', '下午', '夜间'][period] || '时段'

test('属性：排班时段边界偏序与错误信息等价（isPeriodRangeValid <=> getPeriodError === ""）', () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 4 }), timeArb, timeArb, (period, t1, t2) => {
      const [minStart, maxEnd] = getPeriodRange(period)
      const valid = isPeriodRangeValid(period, t1, t2)
      const err = getPeriodError({ period, startTime: t1, endTime: t2 }, resolveLabel(period))
      const expected = Boolean(minStart && maxEnd && t1 < t2 && t1 >= minStart && t2 <= maxEnd)
      assert.equal(valid, expected)
      assert.equal(err === '', expected)
    }),
    pbtOptions()
  )
})

test('属性：已约号源守恒、扩容不改变最小总号源，以及顺位可用时段集合覆盖', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 0, max: 200 }),
      fc.integer({ min: 0, max: 200 }),
      fc.integer({ min: 1, max: 50 }),
      fc.subarray([1, 2, 3]),
      (remain, booked, extra, usedPeriods) => {
        const totalNum = remain + booked
        assert.equal(bookedSlotCount({ totalNum, remainNum: remain }), booked)
        assert.equal(computeMinTotalNum({ totalNum, remainNum: remain }), Math.max(1, booked))
        assert.equal(
          computeMinTotalNum({ totalNum: totalNum + extra, remainNum: remain + extra }),
          computeMinTotalNum({ totalNum, remainNum: remain })
        )

        const next = nextAvailablePeriod(usedPeriods.map((period) => ({ period })))
        const expected = [1, 2, 3].find((p) => !usedPeriods.includes(p)) ?? null
        assert.equal(next, expected)
      }
    ),
    pbtOptions()
  )
})

test('属性：支付截止时间偏序单调性与倒计时格式化不变量', () => {
  const baseDateMs = Date.UTC(2026, 9, 16, 10, 0, 0)
  fc.assert(
    fc.property(
      fc.integer({ min: 0, max: 1440 }),
      fc.integer({ min: 1, max: 120 }),
      fc.integer({ min: -120_000, max: 7_200_000 }),
      fc.integer({ min: 0, max: 7_200_000 }),
      (offsetMin, timeoutMin, deltaA, stepMs) => {
        const createdMs = baseDateMs + offsetMin * 60_000
        const deadlineMs = computePayDeadlineMs(createdMs, timeoutMin)
        assert.equal(deadlineMs, createdMs + timeoutMin * 60_000)

        const deadlineStr = new Date(deadlineMs).toISOString()
        assert.equal(parsePayDeadlineMs(deadlineStr), deadlineMs)

        const order = { status: 0, payStatus: 0, payDeadline: deadlineStr }
        const now1 = createdMs + deltaA
        const now2 = now1 + stepMs

        assert.equal(canSubmitPayment(order, now1), !isPayExpired(order, now1))
        assert.equal(canSubmitPayment(order, now2), !isPayExpired(order, now2))
        if (canSubmitPayment(order, now2)) assert.equal(canSubmitPayment(order, now1), true)
        if (isPayExpired(order, now1)) assert.equal(isPayExpired(order, now2), true)

        const rem1 = remainingPaySeconds(order, now1)
        const rem2 = remainingPaySeconds(order, now2)
        assert.ok(rem1 >= rem2 && rem2 >= 0)

        const formatted = formatPayCountdown(rem1 * 1000)
        assert.match(formatted, /^\d{2,}:[0-5]\d$/)
      }
    ),
    pbtOptions()
  )
})
