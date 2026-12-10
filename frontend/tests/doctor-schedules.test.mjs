import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRenderer, ref } from 'vue'
import { useDoctorSchedules } from '../src/composables/useDoctorSchedules.ts'

test('共享排班时钟处理时段结束、停诊与组件卸载', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: new Date('2026-12-10T09:59:00+08:00') })
  const render = createRenderer({
    insert() {},
    remove() {},
    createComment: () => ({})
  })
  const available = { workDate: '2026-12-10', endTime: '10:00:00', status: 1, remainNum: 2 }
  const schedules = ref([available, { ...available, workDate: '2026-12-11' }, { id: 3 }])
  const doctorStatus = ref(1)
  let plan
  const app = render.createApp({
    setup() {
      plan = useDoctorSchedules(schedules, { doctorStatus })
      return () => null
    }
  })
  app.mount({})
  assert.deepEqual(plan.groupedDays.value.map((group) => group.date), ['2026-12-10', '2026-12-11'])
  assert.equal(plan.isBookable(available), true)
  assert.equal(plan.isBookable({ ...available, remainNum: 0 }), false)
  assert.equal(plan.isBookable({ ...available, status: 0 }), false)
  assert.equal(plan.isBookable({ ...available, doctorAvailable: false }), false)
  doctorStatus.value = 0
  assert.equal(plan.isBookable(available), false)
  doctorStatus.value = 1
  t.mock.timers.tick(60_000)
  assert.equal(plan.isEnded(available), true)
  assert.equal(plan.isBookable(available), false)
  app.unmount()
  t.mock.timers.tick(60_000)
  assert.equal(plan.nowTick.value.hhmm, '10:00')
})
