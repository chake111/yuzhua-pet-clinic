const CLINIC_TIME_ZONE = 'Asia/Shanghai'

const SHORT_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const
const LONG_WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] as const

const CLINIC_PARTS_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: CLINIC_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const NAIVE_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/
const OFFSET_SUFFIX_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i
const COMPACT_OFFSET_RE = /([+-]\d{2})(\d{2})$/

function parseYmdParts(dateStr: string): [number, number, number] | null {
  const m = DATE_ONLY_RE.exec(dateStr)
  if (!m) return null
  const y = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const probe = new Date(Date.UTC(y, month - 1, day))
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null
  }
  return [y, month, day]
}

export function parseClinicTimestamp(raw: string | Date | number | null | undefined): number {
  if (raw === null || raw === undefined || raw === '') return Number.NaN
  if (raw instanceof Date) return raw.getTime()
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : Number.NaN
  if (typeof raw !== 'string') return Number.NaN

  const trimmed = raw.trim()
  if (!trimmed) return Number.NaN
  if (DATE_ONLY_RE.test(trimmed)) {
    return parseYmdParts(trimmed) ? Date.parse(`${trimmed}T00:00:00+08:00`) : Number.NaN
  }

  const isoLike = trimmed.replace(/^(\d{4}-\d{2}-\d{2})\s+/, '$1T')
  const naiveMatch = NAIVE_DATETIME_RE.exec(isoLike)
  if (naiveMatch) {
    const ymd = `${naiveMatch[1]}-${naiveMatch[2]}-${naiveMatch[3]}`
    return parseYmdParts(ymd) ? Date.parse(`${isoLike}+08:00`) : Number.NaN
  }
  if (!OFFSET_SUFFIX_RE.test(isoLike)) return Number.NaN
  return Date.parse(isoLike.replace(COMPACT_OFFSET_RE, '$1:$2'))
}

export function clinicNow(nowMs: number = Date.now()): { date: string; hhmm: string } {
  const map: Record<string, string> = {}
  for (const part of CLINIC_PARTS_FMT.formatToParts(nowMs)) {
    map[part.type] = part.value
  }
  // 原因: 部分 ICU 环境在 hourCycle h23 下午夜仍可能返回 24，归一为 00 避免时段误判
  const hour = map.hour === '24' ? '00' : (map.hour ?? '00')
  return {
    date: `${map.year ?? ''}-${map.month ?? ''}-${map.day ?? ''}`,
    hhmm: `${hour}:${map.minute ?? '00'}`
  }
}

export function clinicToday(nowMs: number = Date.now()): string {
  return clinicNow(nowMs).date
}

export function addClinicDays(dateStr: string, offsetDays: number): string {
  const parts = parseYmdParts(dateStr)
  if (!parts || !Number.isFinite(offsetDays)) return ''
  const [y, month, day] = parts
  const dt = new Date(Date.UTC(y, month - 1, day + offsetDays))
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`
}

export function clinicDateToLocalDate(dateStr: string): Date {
  const parts = parseYmdParts(dateStr)
  if (!parts) return new Date(Number.NaN)
  const [y, month, day] = parts
  return new Date(y, month - 1, day)
}

export function formatClinicDateTime(
  raw: string | Date | number | null | undefined,
  kind: 'date' | 'datetime' | 'clock'
): string {
  const ms = parseClinicTimestamp(raw)
  if (!Number.isFinite(ms)) return ''
  const { date, hhmm } = clinicNow(ms)
  if (kind === 'date') return date
  if (kind === 'clock') return hhmm
  return `${date} ${hhmm}`
}

export function weekdayLabel(dateStr: string | null | undefined, style: 'short' | 'long' = 'short'): string {
  if (!dateStr) return ''
  const parts = parseYmdParts(dateStr)
  if (!parts) return ''
  const [y, month, day] = parts
  const idx = new Date(Date.UTC(y, month - 1, day)).getUTCDay()
  const table = style === 'long' ? LONG_WEEKDAYS : SHORT_WEEKDAYS
  return table[idx] ?? ''
}
