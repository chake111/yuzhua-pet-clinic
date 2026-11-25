// 原因: 首屏关键路径复用原生 DOM 与 .el-message 样式，避免静态捆绑 Element Plus 运行时并支持断网即时提示
export type ToastType = 'success' | 'warning' | 'error' | 'info'

export interface ToastOptions {
  message?: string
  type?: ToastType
  duration?: number
}

export interface ToastHandle {
  close: () => void
}

const activeToasts: HTMLElement[] = []
const BASE_TOP = 20
const GAP = 16
const DEFAULT_DURATION = 3000
const VALID_TYPES: ReadonlySet<string> = new Set(['success', 'warning', 'error', 'info'])

function layoutToasts(): void {
  let top = BASE_TOP
  for (const el of activeToasts) {
    el.style.top = `${top}px`
    top += (el.offsetHeight || 42) + GAP
  }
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

  const el = document.createElement('div')
  el.className = `el-message el-message--${type} is-center`
  el.setAttribute('role', 'alert')
  el.style.zIndex = '3000'

  const content = document.createElement('p')
  content.className = 'el-message__content'
  content.textContent = text
  el.appendChild(content)

  document.body.appendChild(el)
  activeToasts.push(el)
  layoutToasts()

  const close = () => {
    const idx = activeToasts.indexOf(el)
    if (idx >= 0) {
      activeToasts.splice(idx, 1)
      layoutToasts()
    }
    el.remove()
  }

  if (duration > 0) {
    setTimeout(close, duration)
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
