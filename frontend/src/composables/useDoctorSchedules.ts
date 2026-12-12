import { computed, onBeforeUnmount, onMounted, shallowRef, type Ref } from 'vue'
import type { ScheduleVo } from '../api/types.ts'
import { groupSlotsByDate, localNow } from '../domain/schedule.ts'
import { slotEnded } from '../utils/format.ts'

interface DoctorScheduleOptions {
  doctorStatus?: Ref<number | undefined>
  intervalMs?: number
}

export function useDoctorSchedules(schedules: Ref<ScheduleVo[]>, options: DoctorScheduleOptions = {}) {
  const nowTick = shallowRef(localNow())
  const groupedDays = computed(() => groupSlotsByDate(
    schedules.value.filter((slot) => typeof slot.workDate === 'string')
  ))
  let timer: ReturnType<typeof setInterval> | undefined
  function refreshClock() { nowTick.value = localNow() }
  onMounted(() => {
    globalThis.document?.addEventListener('visibilitychange', refreshClock)
    nowTick.value = localNow()
    timer = setInterval(() => { nowTick.value = localNow() }, options.intervalMs ?? 60_000)
  })
  onBeforeUnmount(() => {
    clearInterval(timer)
    globalThis.document?.removeEventListener('visibilitychange', refreshClock)
  })

  function isEnded(slot: ScheduleVo, now = nowTick.value): boolean {
    return slotEnded(slot, now.date, now.hhmm)
  }

  function isBookable(slot: ScheduleVo): boolean {
    return (!options.doctorStatus || options.doctorStatus.value === 1) &&
      slot.doctorAvailable !== false && slot.status === 1 && (slot.remainNum ?? 0) > 0 && !isEnded(slot)
  }

  return { groupedDays, nowTick, isBookable, isEnded }
}
