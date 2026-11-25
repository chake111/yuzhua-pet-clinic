import { ref, shallowRef } from 'vue'
import { clearToken, getToken, setToken } from '@/utils/token'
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
  const user = shallowRef<T | null>(readStoredUser<T>(userKey))

  function apply(vo: T): void {
    const nextToken = vo.token ?? ''
    token.value = nextToken
    user.value = vo
    setToken(kind, nextToken)
    localStorage.setItem(userKey, JSON.stringify(vo))
  }

  async function refresh(): Promise<T | null> {
    if (!token.value) return null
    const p = await fetchProfile()
    const merged = { ...(user.value ?? {}), ...p } as T
    user.value = merged
    localStorage.setItem(userKey, JSON.stringify(merged))
    return merged
  }

  function logout(): void {
    token.value = ''
    user.value = null
    clearToken(kind)
    localStorage.removeItem(userKey)
  }

  return { token, user, apply, refresh, logout }
}
