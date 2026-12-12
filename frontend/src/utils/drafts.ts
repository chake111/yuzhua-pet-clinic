import type { AuthKind } from '../api/types.ts'

const ttl = 2 * 60 * 60 * 1000
const root = 'yuzhua_draft_v1_'
const prefix = (kind: AuthKind) => root + kind + '_'
let timer: ReturnType<typeof setTimeout> | undefined

function scheduleCleanup(delay: number) {
  if (timer !== undefined) return
  timer = setTimeout(expireDrafts, delay)
  const handle = timer as typeof timer & { unref?: () => void }
  handle.unref?.()
}

function deadline(key: string) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null') as { expires?: unknown } | null
    return Number(saved?.expires) || 0
  } catch { return 0 }
}

export function expireDrafts() {
  clearTimeout(timer)
  timer = undefined
  try {
    let next = Infinity
    for (const key of Object.keys(sessionStorage)) {
      if (!key.startsWith(root)) continue
      const remaining = deadline(key) - Date.now()
      if (remaining <= 0 || remaining > ttl) sessionStorage.removeItem(key)
      else next = Math.min(next, remaining)
    }
    if (next < Infinity) scheduleCleanup(next)
  } catch {
    // 原因: 部分浏览器会禁用本地暂存
  }
}

export function clearDrafts(kind: AuthKind, keep?: number) {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(prefix(kind)) && !key.startsWith(prefix(kind) + keep + ':')) sessionStorage.removeItem(key)
    }
  } catch {
      // 原因: 隐私模式下仅保留页面内输入
    }
}

export function draftStore(kind: AuthKind, account: number | undefined, subject: string) {
  const key = prefix(kind) + account + ':' + subject
  let last: { data: string; baseline: string } | undefined
  const erase = () => {
    try { sessionStorage.removeItem(key) } catch {
      // 原因: 存储不可用
    }
  }
  const remove = () => { last = undefined; erase() }
  function read(): { data: string; baseline: string } | null {
    try {
      const value = JSON.parse(sessionStorage.getItem(key) || 'null') as { data: string; baseline: string; expires: number } | null
      if (account && value && value.expires > Date.now() && typeof value.data === 'string') {
        last = value
        return value
      }
    } catch {
      // 原因: 损坏的缓存会在下方清理
    }
    erase()
    return null
  }
  function save(data: string, baseline = '') {
    if (!account || data === baseline) return remove()
    try {
      if (last?.data === data && last.baseline === baseline) return
      sessionStorage.setItem(key, JSON.stringify({ data, baseline, expires: Date.now() + ttl }))
      last = { data, baseline }
      scheduleCleanup(ttl)
    } catch {
      // 原因: 配额不足时保留表单的离开保护
    }
  }
  return { read, save, remove }
}
