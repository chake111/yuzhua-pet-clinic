const numeric = new Set(['pageNum', 'doctorId', 'departmentId', 'status', 'moderateStatus', 'type'])
const strings = new Set(['sort', 'tab'])
export function readFilters(defaults: object, query: Record<string, unknown>) {
  const values: Record<string, number | string> = {}
  for (const key of Object.keys(defaults)) {
    const raw = query[key === 'pageNum' ? 'page' : key]
    if (typeof raw !== 'string') continue
    if (numeric.has(key) && /^\d{1,9}$/.test(raw)) {
      const n = Number(raw)
      const state = ['status', 'moderateStatus', 'type'].includes(key)
      if (state ? n <= 4 : n > 0) values[key] = n
    }
    if (strings.has(key) && /^\w{1,25}$/.test(raw)) values[key] = raw
  }
  return values
}

export function writeFilters(state: object) {
  const query: Record<string, string> = {}
  for (const [key, value] of Object.entries(state)) {
    if (!numeric.has(key) && !strings.has(key)) continue
    if (value == null || value === '' || (key === 'pageNum' && value === 1)) continue
    query[key === 'pageNum' ? 'page' : key] = String(value)
  }
  return query
}
