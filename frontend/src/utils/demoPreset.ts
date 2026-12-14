import type { AuthKind, LoginVo, PathParams } from '../api/types.ts'

type Role = PathParams<'/common/demo/{role}/login', 'post'>['role']

export const roles = {
  USER: { label: '宠主', entry: '/login', home: '/' },
  RECEPTION: { label: '前台', entry: '/admin/login', home: '/admin/appointments' },
  DOCTOR: { label: '医生', entry: '/doctor/login', home: '/admin/appointments' },
  ADMIN: { label: '总部', entry: '/admin/login', home: '/admin/dashboard' }
} as const satisfies Record<Role, { label: string; entry: string; home: string }>

export function demoRole(entry: string, query: unknown): Role | null {
  if (typeof query !== 'string') return null
  const role = query.toUpperCase() as Role
  return Object.hasOwn(roles, role) && roles[role].entry === entry ? role : null
}

const KEY = 'yuzhua_showcase'

interface DemoSession {
  role: Role
  kind: AuthKind
  user: LoginVo
}

export function currentDemo(): DemoSession | null {
  try {
    const data = JSON.parse(sessionStorage.getItem(KEY) || 'null') as DemoSession | null
    return data?.user?.token && Object.hasOwn(roles, data.role) ? data : null
  } catch {
    return null
  }
}

// 原因: 体验登录只覆盖当前标签页，普通医院账号仍由原登录流程管理。
export function saveDemo(role: Role, user: LoginVo) {
  const kind = role === 'USER' ? 'client' : 'admin'
  if (!user.token || user.typ !== kind.toUpperCase()) throw new Error('体验身份无效，请重新进入')
  sessionStorage.setItem(KEY, JSON.stringify({ role, kind, user }))
}

export function endDemo() {
  sessionStorage.removeItem(KEY)
  location.replace('/demo/')
}
