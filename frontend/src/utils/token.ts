// 原因: 独立于 Pinia store 存储，避免请求层与状态层之间形成循环依赖
import { currentDemo } from './demoPreset.ts'

const KEYS = { client: 'yuzhua_client_token', admin: 'yuzhua_admin_token' } as const

type AuthKind = keyof typeof KEYS

/**
 * 读取指定端（client/admin）的持久化登录令牌，缺失时返回空串。
 *
 * 两套身份键名隔离存放，同一浏览器可同时保持用户端与后台登录态。
 */
export function getToken(kind: AuthKind = 'client'): string {
  const demo = currentDemo()
  if (demo) return demo.kind === kind ? demo.user.token || '' : ''
  return localStorage.getItem(KEYS[kind]) || ''
}

/**
 * 覆盖写入当前端隔离键，不会互相影响用户端与后台的双端登录态。
 */
export function setToken(kind: AuthKind, token: string): void {
  localStorage.setItem(KEYS[kind], token)
}

/**
 * 仅移除当前端隔离键（幂等），避免登出或 401 重登后继续携带失效凭据。
 */
export function clearToken(kind: AuthKind): void {
  localStorage.removeItem(KEYS[kind])
}
