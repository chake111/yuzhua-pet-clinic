export interface SchedulePeriodItem {
  period: number
  startTime?: string
  endTime?: string
  totalNum?: number
}

export interface ScheduleSlotSummary {
  id?: number
  doctorId?: number | null
  doctorAvailable?: boolean
  status?: number
  totalNum?: number
  remainNum?: number
  refNum?: number
  workDate?: string
  period?: number
  startTime?: string
  endTime?: string
}

export interface BatchScheduleDraft {
  doctorId?: number | null
  startDate?: string
  endDate?: string
  weekDays: readonly number[]
  overrideTotalNum?: number | null
  periods: readonly SchedulePeriodItem[]
}

const PERIOD_TIMES: Record<number, readonly [string, string]> = {
  1: ['08:30:00', '12:00:00'],
  2: ['13:30:00', '17:30:00'],
  3: ['18:00:00', '21:30:00']
}

const PERIOD_RANGES: Record<number, readonly [string, string]> = {
  1: ['08:00:00', '12:00:00'],
  2: ['13:00:00', '18:00:00'],
  3: ['18:00:00', '22:00:00']
}

export function getPeriodRange(period: number): readonly [string, string] | readonly [] {
  return PERIOD_RANGES[period] ?? []
}

export function getPeriodDefaultTimes(period: number): readonly [string, string] | readonly [] {
  return PERIOD_TIMES[period] ?? []
}

export function isPeriodRangeValid(period: number, startTime: string, endTime: string): boolean {
  const [start, end] = getPeriodRange(period)
  if (!start || !end) return false
  if (!startTime || !endTime || startTime >= endTime) return false
  return startTime >= start && endTime <= end
}

export function getPeriodError(slot: SchedulePeriodItem, periodLabel: string): string {
  const [start, end] = getPeriodRange(slot.period)
  if (!start || !end) return '请选择有效时段'
  if (!slot.startTime || !slot.endTime || slot.startTime >= slot.endTime) {
    return '结束时间必须晚于开始时间'
  }
  if (slot.startTime < start || slot.endTime > end) {
    return `${periodLabel}排班时间须在 ${start.slice(0, 5)}–${end.slice(0, 5)} 内`
  }
  return ''
}

export function samePeriodTime(a: SchedulePeriodItem & { period: number }, b: ScheduleSlotSummary): boolean {
  return a.period === b.period && a.startTime === b.startTime && a.endTime === b.endTime
}

export function isDoctorStoppedForSchedule(
  formDoctorId: number | null | undefined,
  editing: ScheduleSlotSummary | null | undefined,
  doctors: readonly { id: number; status?: number }[]
): boolean {
  if (editing && formDoctorId === editing.doctorId) {
    return editing.doctorAvailable === false
  }
  return doctors.find((doctor) => doctor.id === formDoctorId)?.status === 0
}

export function isCreateStatusOptionDisabled(optionValue: number, doctorStopped: boolean): boolean {
  return optionValue === 1 && doctorStopped
}

export function isPeriodOptionDisabled(
  periods: readonly { period: number }[],
  current: { period: number },
  optionValue: number
): boolean {
  return periods.some((other) => other !== current && other.period === optionValue)
}

export function isScheduleSlotDisabled(slot: ScheduleSlotSummary): boolean {
  return slot.status === 0 && slot.doctorAvailable === false
}

export function bookedSlotCount(slot: Pick<ScheduleSlotSummary, 'totalNum' | 'remainNum'> | null | undefined): number {
  if (!slot) return 0
  return Math.max(0, (slot.totalNum ?? 0) - (slot.remainNum ?? 0))
}

export function computeMinTotalNum(slot: ScheduleSlotSummary | null | undefined): number {
  if (!slot) return 1
  return Math.max(1, bookedSlotCount(slot))
}

export function nextAvailablePeriod(periods: readonly { period: number }[]): number | null {
  const used = new Set(periods.map((item) => item.period))
  return [1, 2, 3].find((period) => !used.has(period)) ?? null
}

export function buildScheduleUpdatePayload(form: {
  doctorId: number | null
  workDate: string
  period: number
  startTime: string
  endTime: string
  totalNum: number
}): {
  doctorId: number | null
  workDate: string
  period: number
  startTime: string
  endTime: string
  totalNum: number
} {
  // 原因: 编辑契约不含 status，省略该字段避免误导调用方以为弹窗可改状态
  return {
    doctorId: form.doctorId,
    workDate: form.workDate,
    period: form.period,
    startTime: form.startTime,
    endTime: form.endTime,
    totalNum: form.totalNum
  }
}

export function validateBatchTemplates(
  batch: BatchScheduleDraft,
  resolveLabel: (period: number) => string
): string | null {
  if (!batch.doctorId) return '请选择医生'
  if (!batch.endDate) return '请选择结束日期'
  if ((batch.startDate ?? '') > batch.endDate) return '开始日期不能晚于结束日期'
  if (!batch.weekDays.length) return '请选择每周的出诊日'
  if (!batch.periods.length) return '请至少配置一个时段'
  if (new Set(batch.periods.map((p) => p.period)).size !== batch.periods.length) {
    return '每个时段只能配置一次'
  }
  for (const item of batch.periods) {
    const error = getPeriodError(item, resolveLabel(item.period))
    if (error) return error
  }
  return null
}

export function resolveScheduleSlotState(
  row: ScheduleSlotSummary,
  now: { date: string; hhmm: string },
  isSlotEnded: (slot: ScheduleSlotSummary, todayStr: string, nowHHmm: string) => boolean
): { label: string; tone: string } {
  if (row.doctorAvailable === false || row.status !== 1) {
    return { label: '已停诊', tone: 'danger' }
  }
  if (isSlotEnded(row, now.date, now.hhmm)) {
    return { label: '已结束', tone: 'terminated' }
  }
  if ((row.remainNum ?? 0) <= 0) {
    return { label: '已约满', tone: 'warning' }
  }
  return { label: '可预约', tone: 'success' }
}
