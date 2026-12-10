import assert from 'node:assert/strict'
import { test } from 'node:test'
import { slotEnded } from '../src/utils/format.ts'
import { groupSlotsByDate, localNow } from '../src/domain/schedule.ts'

test('localNow 在午夜 00:05 Asia/Shanghai 不返回 24:xx 且跨时区一致', () => {
  const midnightPlus5 = new Date('2026-10-16T16:05:00Z')
  assert.deepEqual(localNow(midnightPlus5), { date: '2026-10-17', hhmm: '00:05' })

  const beforeMidnight = new Date('2026-10-16T15:59:00Z')
  assert.deepEqual(localNow(beforeMidnight), { date: '2026-10-16', hhmm: '23:59' })
})

test('slotEnded 与 localNow 在北京时间午夜不误判全天号源已结束', () => {
  const now = localNow(new Date('2026-10-16T16:05:00Z'))
  assert.equal(slotEnded({ workDate: '2026-10-17', endTime: '12:00:00' }, now.date, now.hhmm), false)
  assert.equal(slotEnded({ workDate: '2026-10-17', endTime: '00:05:00' }, now.date, now.hhmm), true)
  assert.equal(slotEnded({ workDate: '2026-10-16', endTime: '23:59:00' }, now.date, now.hhmm), true)
  assert.equal(slotEnded(null, now.date, now.hhmm), false)
})

test('groupSlotsByDate 按 workDate 稳定分组且不改写日期键', () => {
  const groups = groupSlotsByDate([
    { workDate: '2026-10-17', id: 1 },
    { workDate: '2026-10-18', id: 2 },
    { workDate: '2026-10-17', id: 3 }
  ])
  assert.deepEqual(groups, [
    { date: '2026-10-17', list: [{ workDate: '2026-10-17', id: 1 }, { workDate: '2026-10-17', id: 3 }] },
    { date: '2026-10-18', list: [{ workDate: '2026-10-18', id: 2 }] }
  ])
})
