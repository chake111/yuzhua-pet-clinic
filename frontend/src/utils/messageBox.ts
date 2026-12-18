import type { AppContext } from 'vue'
import { ElMessageBox as RawElMessageBox, type ElMessageBoxOptions, type ElMessageBoxShortcutMethod, type IElMessageBox } from 'element-plus'
import 'element-plus/es/components/message-box/style/css'

const DEFAULT_CONFIRM_OPTS: ElMessageBoxOptions = { confirmButtonText: '确定', cancelButtonText: '取消' }
const DEFAULT_ALERT_OPTS: ElMessageBoxOptions = { confirmButtonText: '确定' }

function mergeDefaults(defaults: ElMessageBoxOptions, options?: ElMessageBoxOptions): ElMessageBoxOptions {
  const merged: ElMessageBoxOptions = { ...defaults, ...(options || {}) }
  if (!merged.confirmButtonText && defaults.confirmButtonText) {
    merged.confirmButtonText = defaults.confirmButtonText
  }
  if (!merged.cancelButtonText && defaults.cancelButtonText) {
    merged.cancelButtonText = defaults.cancelButtonText
  }
  return merged
}

function wrapBoxMethod(fn: ElMessageBoxShortcutMethod, defaults: ElMessageBoxOptions): ElMessageBoxShortcutMethod {
  return (
    message: ElMessageBoxOptions['message'],
    titleOrOptions?: ElMessageBoxOptions['title'],
    optionsOrContext?: ElMessageBoxOptions | AppContext | null,
    appContext?: AppContext | null
  ) => {
    if (titleOrOptions !== null && typeof titleOrOptions === 'object' && !('__v_isVNode' in titleOrOptions)) {
      const merged = mergeDefaults(defaults, titleOrOptions)
      return optionsOrContext === undefined
        ? fn(message, merged)
        : fn(message, '', merged, optionsOrContext as AppContext | null)
    }
    const merged = mergeDefaults(defaults, optionsOrContext as ElMessageBoxOptions | undefined)
    return fn(message, titleOrOptions ?? '', merged, appContext)
  }
}

const wrappedMethods = {
  confirm: wrapBoxMethod(RawElMessageBox.confirm, DEFAULT_CONFIRM_OPTS),
  prompt: wrapBoxMethod(RawElMessageBox.prompt, DEFAULT_CONFIRM_OPTS),
  alert: wrapBoxMethod(RawElMessageBox.alert, DEFAULT_ALERT_OPTS)
}

export const ElMessageBox: IElMessageBox = new Proxy(RawElMessageBox, {
  get(target, prop, receiver) {
    if (prop === 'confirm' || prop === 'prompt' || prop === 'alert') {
      return wrappedMethods[prop]
    }
    return Reflect.get(target, prop, receiver) as unknown
  }
})
