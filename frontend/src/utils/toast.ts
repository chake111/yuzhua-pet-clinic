export type ToastType = 'success' | 'warning' | 'error' | 'info'

export interface ToastOptions {
  message?: string
  type?: ToastType
  duration?: number
}

export interface ToastHandle {
  close: () => void
}

const DEFAULT_DURATION = 3000
const VALID_TYPES: ReadonlySet<string> = new Set(['success', 'warning', 'error', 'info'])

let hostEl: HTMLElement | null = null
let hostDoc: Document | null = null

function ensureHost(): HTMLElement {
  if (hostEl && hostDoc === document && hostEl.isConnected !== false) {
    return hostEl
  }
  const host = document.createElement('div')
  host.className = 'pc-toast-host'
  document.body.appendChild(host)
  hostEl = host
  hostDoc = document
  return host
}

function showToast(options: string | ToastOptions, fallbackType: ToastType = 'info'): ToastHandle | undefined {
  if (typeof document === 'undefined' || !document.body) return
  const normalized: ToastOptions = typeof options === 'string'
    ? { message: options, type: fallbackType }
    : { type: fallbackType, ...(options || {}) }
  const text = String(normalized.message ?? '').trim()
  if (!text) return
  const type = normalized.type && VALID_TYPES.has(normalized.type) ? normalized.type : 'info'
  const duration = typeof normalized.duration === 'number' ? normalized.duration : DEFAULT_DURATION

  // 原因: 首屏关键路径复用原生 DOM 与 .el-message 样式，避免静态捆绑 Element Plus
  const el = document.createElement('div')
  el.className = `el-message el-message--${type} is-center`
  el.setAttribute('role', type === 'error' || type === 'warning' ? 'alert' : 'status')

  const content = document.createElement('p')
  content.className = 'el-message__content'
  content.textContent = text
  el.appendChild(content)

  ensureHost().appendChild(el)

  let closed = false
  let timerId: ReturnType<typeof setTimeout> | undefined
  const close = () => {
    if (closed) return
    closed = true
    if (timerId !== undefined) clearTimeout(timerId)
    el.remove()
  }

  if (duration > 0) {
    timerId = setTimeout(close, duration)
  }
  return { close }
}

export interface ToastCallable {
  (options: string | ToastOptions): ToastHandle | undefined
  success: (message: string) => ToastHandle | undefined
  warning: (message: string) => ToastHandle | undefined
  info: (message: string) => ToastHandle | undefined
  error: (message: string) => ToastHandle | undefined
}

export const toast: ToastCallable = Object.assign(
  (options: string | ToastOptions) => showToast(options, 'info'),
  {
    success: (message: string) => showToast(message, 'success'),
    warning: (message: string) => showToast(message, 'warning'),
    info: (message: string) => showToast(message, 'info'),
    error: (message: string) => showToast(message, 'error')
  }
)
