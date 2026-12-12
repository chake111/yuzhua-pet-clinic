import type { AuthKind } from '../api/types.ts'

const ttl = 2 * 60 * 60 * 1000
const prefix = (kind: AuthKind) => 'yuzhua_draft_v1_' + kind + '_'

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
  const remove = () => {
    try { sessionStorage.removeItem(key) } catch {
      // 原因: 存储不可用
    }
  }
  function read(): { data: string; baseline: string } | null {
    try {
      const value = JSON.parse(sessionStorage.getItem(key) || 'null') as { data: string; baseline: string; expires: number } | null
      if (account && value && value.expires > Date.now() && typeof value.data === 'string') return value
    } catch {
      // 原因: 损坏的缓存会在下方清理
    }
    remove()
    return null
  }
  function save(data: string, baseline = '') {
    if (!account || data === baseline) return remove()
    try {
      sessionStorage.setItem(key, JSON.stringify({ data, baseline, expires: Date.now() + ttl }))
    } catch {
      // 原因: 配额不足时保留表单的离开保护
    }
  }
  return { read, save, remove }
}
