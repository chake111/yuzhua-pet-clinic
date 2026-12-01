const DUMMY_ORIGIN = 'https://yuzhua.invalid'
const ADMIN_PATH_RE = /^\/admin(?:\/|\?|#|$)/
const LOGIN_LOOP_RE = /^\/(?:admin\/)?login\/?$/

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

export function resolveSafeRedirect(raw: unknown, side: 'client' | 'admin', fallback: string): string {
  if (typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback
  if (trimmed.includes('\\') || hasControlChar(trimmed)) return fallback

  let parsed: URL
  try {
    parsed = new URL(trimmed, DUMMY_ORIGIN)
  } catch {
    return fallback
  }
  if (parsed.origin !== DUMMY_ORIGIN) return fallback
  if (LOGIN_LOOP_RE.test(parsed.pathname)) return fallback

  const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`
  const isAdminPath = ADMIN_PATH_RE.test(normalized)
  if (side === 'admin' && !isAdminPath) return fallback
  if (side === 'client' && isAdminPath) return fallback
  return normalized
}
