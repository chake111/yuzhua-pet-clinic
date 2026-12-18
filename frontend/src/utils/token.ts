import { currentDemo } from './demoPreset.ts'

const KEYS = { client: 'yuzhua_client_token', admin: 'yuzhua_admin_token' } as const

type AuthKind = keyof typeof KEYS

export function getToken(kind: AuthKind = 'client'): string {
  const demo = currentDemo()
  if (demo) return demo.kind === kind ? demo.user.token || '' : ''
  return localStorage.getItem(KEYS[kind]) || ''
}

export function setToken(kind: AuthKind, token: string): void {
  localStorage.setItem(KEYS[kind], token)
}

export function clearToken(kind: AuthKind): void {
  localStorage.removeItem(KEYS[kind])
}
