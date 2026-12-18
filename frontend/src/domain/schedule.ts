import { clinicNow } from '../utils/clinicTime.ts'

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

export function localNow(date: Date = new Date()): LocalNowClock {
  return clinicNow(date.getTime())
}
