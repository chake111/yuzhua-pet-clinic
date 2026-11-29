export interface DemoPreset {
  readonly username: string
  readonly password: string
}

const DEMO_PRESETS: Record<string, Record<string, string>> = {
  client: {
    user: 'zhangsan'
  },
  admin: {
    doctor: 'doctor01',
    admin: 'admin'
  }
}

// 原因: 仅用于登录页表单预填而不触发自动登录
export function resolveDemoPreset(
  side: unknown,
  demoQuery: unknown,
  demoPassword: unknown = import.meta.env?.VITE_DEMO_PASSWORD
): DemoPreset | null {
  if (typeof side !== 'string' || !Object.prototype.hasOwnProperty.call(DEMO_PRESETS, side)) {
    return null
  }
  if (typeof demoQuery !== 'string') {
    return null
  }
  const normalized = demoQuery.trim().toLowerCase()
  if (!normalized) {
    return null
  }
  const sidePresets = DEMO_PRESETS[side]
  if (!sidePresets || !Object.prototype.hasOwnProperty.call(sidePresets, normalized)) {
    return null
  }
  const username = sidePresets[normalized]
  if (!username) {
    return null
  }
  // 原因: VITE_DEMO_PASSWORD 缺失、为空或非字符串时降级为空串，避免回退硬编码口令
  const password = typeof demoPassword === 'string' && demoPassword.length > 0 ? demoPassword : ''
  return {
    username,
    password
  }
}
