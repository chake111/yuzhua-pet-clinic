import {
  addClinicDays,
  clinicToday,
  formatClinicDateTime,
  parseClinicTimestamp,
  weekdayLabel
} from './clinicTime.ts'

// 原因: 旧预约保存了院址标签，展示和比较时忽略标签可避免误报迁址。
export function clinicAddress(value?: string | null): string {
  return value?.replace(/^示例地址 · /, '') ?? ''
}

export function paymentChannelName(channel?: string | null): string {
  if (channel === 'ALIPAY') return '支付宝'
  if (channel === 'MOCK') return '在线收银台'
  return '其他渠道'
}

export function toDate(v: string | number | Date | null | undefined): string {
  return formatClinicDateTime(v, 'date')
}

export function toDateTime(v: string | number | Date | null | undefined): string {
  return formatClinicDateTime(v, 'datetime') || '—'
}

export function visitTimeRange(start?: string, end?: string): string {
  if (!start || !end) return ''
  return start.slice(0, 5) + '–' + end.slice(0, 5)
}

export function toClock(v: string | number | Date | null | undefined): string {
  return formatClinicDateTime(v, 'clock') || '—'
}

export function today(): string {
  return clinicToday()
}

// 原因: 需由调用方注入响应式时钟触发更新；同医院时区零填充字符串按字典序比较可避开 Date 解析差异
export function slotEnded(
  s: { workDate?: string; endTime?: string } | null | undefined,
  todayStr: string,
  nowHHmm: string
): boolean {
  if (!s?.workDate || !s?.endTime) return false
  return s.workDate < todayStr ||
    (s.workDate === todayStr && s.endTime.slice(0, 5) <= nowHHmm)
}

export function since(v: string | number | Date | null | undefined): string {
  if (!v) return ''
  const t = parseClinicTimestamp(v)
  if (!Number.isFinite(t)) return ''
  const min = Math.floor((Date.now() - t) / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  if (min < 1440) return `${Math.floor(min / 60)} 小时前`
  return toDate(v)
}

export function money(v: number | string | null | undefined): string {
  const n = Number(v ?? 0)
  return `¥ ${n.toFixed(2)}`
}

export function maskPhone(v: string | null | undefined): string {
  const s = String(v || '')
  return s.length === 11 ? `${s.slice(0, 3)}****${s.slice(7)}` : s || '—'
}

export function dayLabel(dateStr: string | null | undefined): string {
  if (!dateStr) return ''
  const t = clinicToday()
  if (dateStr === t) return '今天'
  if (dateStr === addClinicDays(t, 1)) return '明天'
  const parts = dateStr.split('-')
  const month = Number(parts[1])
  const day = Number(parts[2])
  const week = weekdayLabel(dateStr, 'short')
  if (!Number.isFinite(month) || !Number.isFinite(day) || !week) return dateStr
  return `${month}月${day}日 ${week}`
}
