import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildScheduleUpdatePayload,
  computeMinTotalNum,
  getPeriodDefaultTimes,
  getPeriodError,
  getPeriodRange,
  isPeriodOptionDisabled,
  isPeriodRangeValid,
  isScheduleSlotDisabled,
  nextAvailablePeriod,
  samePeriodTime,
  validateBatchTemplates
} from '../src/domain/scheduleFormRules.ts'

const resolveLabel = (period) => ['', '上午', '下午', '夜间'][period] || ''

test('班次时段边界校验覆盖上午/下午/夜间全区间', () => {
  for (const [period, startTime, endTime] of [[1, '08:00:00', '12:00:00'], [2, '13:00:00', '18:00:00'], [3, '18:00:00', '22:00:00']]) {
    assert.deepEqual(getPeriodRange(period), [startTime, endTime])
    assert.equal(isPeriodRangeValid(period, startTime, endTime), true)
    assert.equal(getPeriodError({ period, startTime, endTime }, resolveLabel(period)), '')
    assert.ok(getPeriodError({ period, startTime: '07:59:59', endTime }, resolveLabel(period)))
    assert.ok(getPeriodError({ period, startTime, endTime: '22:00:01' }, resolveLabel(period)))
    assert.ok(getPeriodError({ period, startTime, endTime: startTime }, resolveLabel(period)))
  }
})

test('编辑历史时段与更新请求体剔除 status 并验证默认时段', () => {
  const editingRow = { id: 9, doctorId: 1, workDate: '2020-01-01', period: 1, startTime: '14:00:00', endTime: '16:00:00', totalNum: 20, status: 1 }
  const editForm = {
    doctorId: editingRow.doctorId,
    workDate: editingRow.workDate,
    period: editingRow.period,
    startTime: editingRow.startTime,
    endTime: editingRow.endTime,
    totalNum: 25,
    status: 1
  }
  assert.equal(samePeriodTime(editForm, editingRow), true)
  const updatePayload = buildScheduleUpdatePayload(editForm)
  assert.equal('status' in updatePayload, false, '编辑请求体不应包含 status 字段')
  assert.equal(updatePayload.startTime, '14:00:00')

  assert.deepEqual(getPeriodDefaultTimes(2), ['13:30:00', '17:30:00'])
  assert.deepEqual(getPeriodDefaultTimes(3), ['18:00:00', '21:30:00'])
})

test('批量排班模板校验非法区间、合法模板与时段重复', () => {
  const invalidBatchError = validateBatchTemplates({
    doctorId: 1,
    startDate: '2099-01-01',
    endDate: '2099-01-01',
    weekDays: [1, 2, 3, 4, 5],
    periods: [{ period: 1, startTime: '14:00:00', endTime: '16:00:00', totalNum: 20 }]
  }, resolveLabel)
  assert.ok(invalidBatchError)

  assert.equal(validateBatchTemplates({
    doctorId: 1,
    startDate: '2099-01-01',
    endDate: '2099-01-01',
    weekDays: [1, 2, 3, 4, 5],
    periods: [{ period: 1, startTime: '08:00:00', endTime: '12:00:00', totalNum: 20 }]
  }, resolveLabel), null)

  const periodOne = { period: 1, startTime: '08:00:00', endTime: '12:00:00', totalNum: 20 }
  const duplicateBatchError = validateBatchTemplates({
    doctorId: 1,
    startDate: '2099-01-01',
    endDate: '2099-01-01',
    weekDays: [1, 2],
    periods: [periodOne, { ...periodOne }]
  }, resolveLabel)
  assert.equal(duplicateBatchError, '每个时段只能配置一次')
})

test('顺位可用时段切换、选项禁用、号源下限与排班开关判定', () => {
  const periods = [{ period: 1, startTime: '08:00:00', endTime: '12:00:00', totalNum: 20 }]
  const next1 = nextAvailablePeriod(periods)
  assert.equal(next1, 2)
  periods.push({ period: next1, startTime: '13:30:00', endTime: '17:30:00', totalNum: 20 })
  const next2 = nextAvailablePeriod(periods)
  assert.equal(next2, 3)
  periods.push({ period: next2, startTime: '18:00:00', endTime: '21:30:00', totalNum: 20 })
  assert.equal(nextAvailablePeriod(periods), null)
  assert.deepEqual(periods.map((p) => p.period), [1, 2, 3])
  periods.splice(1, 1)
  assert.equal(nextAvailablePeriod(periods), 2)

  assert.equal(isPeriodOptionDisabled(periods, periods[0], 1), false)
  assert.equal(isPeriodOptionDisabled(periods, periods[0], 3), true)

  assert.equal(computeMinTotalNum(null), 1)
  assert.equal(computeMinTotalNum({ totalNum: 20, remainNum: 20 }), 1)
  assert.equal(computeMinTotalNum({ totalNum: 20, remainNum: 17 }), 3)
  assert.equal(isScheduleSlotDisabled({ status: 0, doctorAvailable: false }), true)
  assert.equal(isScheduleSlotDisabled({ status: 1, doctorAvailable: false }), false)
})
