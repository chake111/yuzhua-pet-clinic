interface Batch {
  startDate: string
  endDate: string
  weekDays: number[]
  overrideTotalNum?: number | null
  periods: { period: number; totalNum: number }[]
}

export function previewBatch(batch: Batch, existing: readonly { workDate?: string; period?: number }[]) {
  const start = Date.parse(batch.startDate)
  const end = Date.parse(batch.endDate)
  const day = 86400000
  if (!(end >= start) || end - start >= 90 * day) throw new Error('请选择 1 至 90 天的日期范围')
  const slots = new Set(existing.map(row => String(row.workDate) + '/' + row.period))
  const summary = { created: 0, skipped: 0, total: 0 }
  for (let time = start; time <= end; time += day) {
    const date = new Date(time)
    if (!batch.weekDays.includes(date.getUTCDay() || 7)) continue
    for (const template of batch.periods) {
      if (slots.has(date.toISOString().slice(0, 10) + '/' + template.period)) summary.skipped++
      else {
        summary.created++
        summary.total += batch.overrideTotalNum || template.totalNum
      }
    }
  }
  return summary
}
