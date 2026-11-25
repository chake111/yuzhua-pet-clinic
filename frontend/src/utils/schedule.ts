export interface DateSlot {
  workDate: string
}

export interface DateSlotGroup<T extends DateSlot> {
  readonly date: string
  readonly list: T[]
}

export interface LocalNowClock {
  readonly date: string
  readonly hhmm: string
}

export function groupSlotsByDate<T extends DateSlot>(slots: readonly T[]): DateSlotGroup<T>[] {
  const map = new Map<string, T[]>()
  for (const s of slots) {
    let group = map.get(s.workDate)
    if (!group) {
      group = []
      map.set(s.workDate, group)
    }
    group.push(s)
  }
  return [...map.entries()].map(([date, list]) => ({ date, list }))
}

// 原因: 提交前兜底校验需读取实时值，不可复用 60 秒轮询时钟缓存以免放行过期时段
export function localNow(date: Date = new Date()): LocalNowClock {
  return {
    date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
    hhmm: `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }
}
