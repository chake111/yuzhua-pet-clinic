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

interface Entry extends ToastHandle {
  key: string
  stamp: number
  resume: () => void
}
const queue: Entry[] = []
let hostEl: HTMLElement | null = null
let hostDoc: Document | null = null

function ensureHost(): HTMLElement {
  if (hostEl && hostDoc === document && hostEl.isConnected !== false) {
    return hostEl
  }
  queue.splice(0).forEach(item => item.close())
  const host = document.createElement('div')
  host.setAttribute('aria-live', 'polite')
  host.setAttribute('aria-atomic', 'false')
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
  return display(text, type, normalized.duration)
}

function display(text: string, type: ToastType, timeout?: number) {
  const host = ensureHost()
  const key = type + ':' + text
  const prev = queue.find(item => item.key === key && Date.now() - item.stamp < DEFAULT_DURATION)
  if (prev) {
    prev.stamp = Date.now()
    prev.resume()
    return prev
  }
  if (queue.length >= 3) queue[0]?.close()
  const duration = timeout ?? (type === 'error' ? 4500 : DEFAULT_DURATION)

  // 原因: 首屏关键路径复用原生 DOM 与 .el-message 样式，避免静态捆绑 Element Plus
  const el = document.createElement('div')
  el.className = `el-message el-message--${type} is-center`
  el.setAttribute('role', type === 'error' || type === 'warning' ? 'alert' : 'status')

  const content = document.createElement('p')
  content.className = 'el-message__content'
  content.textContent = text
  el.appendChild(content)

  host.appendChild(el)
  return registerToast(el, key, duration)
}

function registerToast(el: HTMLElement, key: string, duration: number): Entry {
  let timer: ReturnType<typeof setTimeout> | undefined
  const pause = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  const close = () => {
    pause()
    const i = queue.indexOf(entry)
    if (i >= 0) queue.splice(i, 1)
    el.remove()
  }
  const resume = () => {
    pause()
    if (duration > 0 && !el.matches?.(':hover,:focus-within')) timer = setTimeout(close, duration)
  }
  const entry = { key, stamp: Date.now(), close, resume }
  queue.push(entry)
  const button = document.createElement('button')
  button.type = 'button'
  button.setAttribute('aria-label', '关闭提示')
  button.onclick = close
  el.appendChild(button)
  el.onmouseenter = pause
  el.addEventListener?.('focusin', pause)
  el.addEventListener?.('focusout', () => queueMicrotask(() => { if (queue.includes(entry)) resume() }))
  el.onmouseleave = () => queueMicrotask(() => { if (queue.includes(entry)) resume() })
  el.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); close() } }
  resume()
  return entry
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
