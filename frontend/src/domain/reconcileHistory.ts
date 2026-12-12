import type { ConsultMessageVo as Message } from '../api/types.ts'

type Query = { beforeId?: number; afterId?: number; pageSize: number }

export async function reconcileHistory(
  old: readonly Message[], snapshot: readonly Message[], fetchPage: (query: Query) => Promise<readonly Message[]>
): Promise<readonly Message[]> {
  if (!old.length || snapshot.length < 20) return snapshot
  const start = old[0]!.id
  const end = old.at(-1)!.id
  const first = snapshot[0]!.id
  const result = new Map<number, Message>()
  const add = (row: Message) => {
    if (row.sessionId === snapshot[0]!.sessionId && row.id >= start) result.set(row.id, row)
  }
  let afterId = end
  while (afterId < first) {
    const rows = await fetchPage({ afterId, pageSize: 50 })
    const next = rows.at(-1)?.id
    if (!next || next <= afterId) throw new Error('增量消息同步中断')
    rows.forEach(add)
    afterId = next
  }
  let beforeId = Math.min(first, end + 1)
  while (beforeId > start) {
    const rows = await fetchPage({ beforeId, pageSize: 50 })
    rows.forEach(add)
    if (rows.length < 50) break
    const next = rows.at(-1)!.id
    if (next >= beforeId) throw new Error('历史消息同步中断')
    beforeId = next
  }
  snapshot.forEach(row => result.set(row.id, row))
  return [...result.values()].sort((x, y) => x.id - y.id)
}
