import { currentDemo, endDemo, saveDemo } from '../utils/demoPreset.ts'
import { clearDrafts } from '../utils/drafts.ts'
import { ref, shallowRef, onScopeDispose } from 'vue'
import { clearToken, getToken, setToken } from '../utils/token.ts'
import type { AuthKind, LoginVo } from '@/api/types'

interface CreateSessionOptions<T extends LoginVo> {
  kind: AuthKind
  userKey: string
  fetchProfile: () => Promise<Partial<T>>
}

function readStoredUser<T>(userKey: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(userKey) || 'null') as T | null
  } catch {
    return null
  }
}

/**
 * 两套登录态共用的会话持久化内部实现：写入、刷新、退出。
 *
 * 每次调用各自创建独立的响应式状态——两端（用户端/后台）互不共享，
 * 同一浏览器可以同时挂着两个身份。token 分类与 localStorage 键由调用方给定，
 * 公开形状（token/user + apply/refresh/logout）保持与原两份实现一致。
 */
export function createSession<T extends LoginVo>({ kind, userKey, fetchProfile }: CreateSessionOptions<T>) {
  const token = ref(getToken(kind))
  const demo = currentDemo()
  const user = shallowRef<T | null>(demo ? (demo.kind === kind ? demo.user as T : null) : readStoredUser<T>(userKey))

  function apply(vo: T): void {
    const nextToken = vo.token ?? ''
    clearDrafts(kind, vo.id)
    token.value = nextToken
    user.value = vo
    setToken(kind, nextToken)
    localStorage.setItem(userKey, JSON.stringify(vo))
  }

  async function refresh(): Promise<T | null> {
    if (!token.value) return null
    const started = token.value
    const p = await fetchProfile()
    if (token.value !== started || getToken(kind) !== started) return null
    const merged = { ...(user.value ?? {}), ...p } as T
    user.value = merged
    if (demo) saveDemo(demo.role, merged)
    else localStorage.setItem(userKey, JSON.stringify(merged))
    return merged
  }

  function logout(): void {
    if (demo) return endDemo()
    clearDrafts(kind)
    localStorage.setItem(userKey + '_logout', String(Date.now()))
    token.value = ''
    user.value = null
    clearToken(kind)
    localStorage.removeItem(userKey)
  }

  function sync(event: StorageEvent) {
    if (demo) return
    if (event.key === userKey + '_logout' || !event.key) clearDrafts(kind)
    const current = getToken(kind)
    if (current === token.value && event.key !== userKey) return
    const previous = token.value
    const next = current ? readStoredUser<T>(userKey) : null
    if (next) clearDrafts(kind, next.id)
    token.value = current
    user.value = next
    if (current !== previous && location.pathname.startsWith('/admin') === (kind === 'admin')) {
      window.dispatchEvent(new Event('yuzhua:identity'))
      location.reload()
    }
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', sync)
    onScopeDispose(() => window.removeEventListener('storage', sync))
  }
  return { token, user, apply, refresh, logout }
}
