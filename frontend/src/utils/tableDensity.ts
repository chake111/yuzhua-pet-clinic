export interface TableColumnDef {
  readonly key: string
  readonly label: string
  readonly width: number
}

export interface DensityStep {
  readonly min: number
  readonly drop: readonly string[]
}

export const DOCTOR_COLUMNS: readonly TableColumnDef[] = [
  { key: 'doctor', label: '医生', width: 160 },
  { key: 'department', label: '科室', width: 96 },
  { key: 'specialty', label: '擅长', width: 168 },
  { key: 'experience', label: '经验', width: 72 },
  { key: 'fee', label: '问诊费', width: 86 },
  { key: 'rating', label: '评分', width: 92 },
  { key: 'appointments', label: '接诊', width: 72 },
  { key: 'online', label: '在线', width: 76 },
  { key: 'status', label: '状态', width: 80 },
  { key: 'actions', label: '操作', width: 210 }
]

const DOCTOR_LADDER: readonly DensityStep[] = [
  { min: 1112, drop: [] },
  { min: 968, drop: ['experience', 'appointments'] },
  { min: 790, drop: ['experience', 'appointments', 'fee', 'rating'] },
  { min: 714, drop: ['experience', 'appointments', 'fee', 'rating', 'online'] },
  { min: 618, drop: ['experience', 'appointments', 'fee', 'rating', 'online', 'department'] },
  { min: 0, drop: ['experience', 'appointments', 'fee', 'rating', 'online', 'department', 'specialty'] }
]

const ALWAYS_VISIBLE = new Set(['doctor', 'status', 'actions'])

// 原因: 按调用方实测的容器 width 匹配阶梯收起次要列，并始终保留 doctor/status/actions
export function hiddenColumns(width: number, ladder: readonly DensityStep[] = DOCTOR_LADDER): Set<string> {
  const tier = ladder.find((step) => width >= step.min) ?? ladder[ladder.length - 1]
  if (!tier) return new Set()
  return new Set(tier.drop.filter((key) => !ALWAYS_VISIBLE.has(key)))
}

export function visibleWidth(
  width: number,
  columns: readonly TableColumnDef[] = DOCTOR_COLUMNS,
  ladder: readonly DensityStep[] = DOCTOR_LADDER
): number {
  const hidden = hiddenColumns(width, ladder)
  return columns.reduce((sum, column) => sum + (hidden.has(column.key) ? 0 : column.width), 0)
}

export function visibleColumns(width: number, columns: readonly { width: number; key: string }[]) {
  const visible = new Set<string>()
  let used = 0
  for (const column of columns) {
    if (visible.size >= 2 && used + column.width > width) continue
    visible.add(column.key)
    used += column.width
  }
  return visible
}
