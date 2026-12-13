export type ToastType = 'success' | 'warning' | 'error' | 'info'
export interface ToastOptions {
  message?: string
  type?: ToastType
  duration?: number
}
export interface ToastHandle { close: () => void }

export interface ToastEntry extends ToastHandle {
  type: ToastType
  text: string
  role: 'alert' | 'status'
  pause: () => void
  resume: () => void
}

const DEFAULT_DURATION = 3000
const types = new Set(['success', 'warning', 'error', 'info'])

// 原因: 请求层同步返回关闭句柄，首次显示时再加载 Element Plus。
export function createToast(render: (entry: ToastEntry) => Promise<ToastHandle>) {
  const queue: ToastEntry[] = []

  function show(input: string | ToastOptions) {
    if (typeof document === 'undefined' || !document.body) return
    const options = typeof input === 'string' ? { message: input } : input
    const text = options.message?.trim()
    if (!text) return
    const type = options.type && types.has(options.type) ? options.type : 'info'
    const previous = queue.find(item => item.text === text && item.type === type)
    if (previous) {
      previous.resume()
      return previous
    }
    if (queue.length >= 3) queue[0]?.close()
    const duration = options.duration ?? (type === 'error' ? 4500 : DEFAULT_DURATION)
    let timer: ReturnType<typeof setTimeout> | undefined
    let handle: ToastHandle | undefined
    const entry: ToastEntry = {
      text, type,
      role: type === 'error' || type === 'warning' ? 'alert' : 'status',
      pause() { clearTimeout(timer) },
      resume() {
        entry.pause()
        if (handle && duration > 0) timer = setTimeout(entry.close, duration)
      },
      close() {
        const index = queue.indexOf(entry)
        if (index < 0) return
        queue.splice(index, 1)
        entry.pause()
        handle?.close()
      }
    }
    queue.push(entry)
    void render(entry).then(result => {
      if (!queue.includes(entry)) return result.close()
      handle = result
      entry.resume()
    }).catch(entry.close)
    return entry
  }

  return Object.assign(show, {
    success: (message: string) => show({ message, type: 'success' }),
    warning: (message: string) => show({ message, type: 'warning' }),
    info: (message: string) => show({ message, type: 'info' }),
    error: (message: string) => show({ message, type: 'error' })
  })
}

export const toast = createToast(async entry => {
  const { showMessage } = await import('./showMessage.ts')
  return showMessage(entry)
})
