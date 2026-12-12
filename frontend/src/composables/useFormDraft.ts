import { onBeforeUnmount, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { draftStore } from '../utils/drafts.ts'
import { getToken } from '../utils/token.ts'
import type { AuthKind } from '../api/types.ts'

export function useFormDraft<T extends object>(form: T, subject: string | (() => string), id?: number, kind: AuthKind = 'client') {
  let store = draftStore(kind, id, typeof subject === 'string' ? subject : subject())
  const token = getToken(kind)
  let baseline = ''
  let active = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const snapshot = () => JSON.stringify(form)
  const dirty = () => active && baseline !== snapshot()
  const flush = () => {
    clearTimeout(timer)
    if (active && token === getToken(kind)) store.save(snapshot(), baseline)
  }
  function start() {
    baseline = snapshot()
    active = true
    const saved = store.read()
    if (!saved || saved.data === baseline) return
    const warning = saved.baseline !== baseline ? '当前资料与上次填写时不同，请仔细核对。' : ''
    if (!window.confirm(warning + '检测到上次未保存的草稿，是否恢复？')) return store.remove()
    try {
      const values = JSON.parse(saved.data) as T
      for (const key of Object.keys(form) as (keyof T)[]) {
        if (Object.hasOwn(values, key)) form[key] = values[key]
      }
    } catch { store.remove() }
  }
  const saved = (confirmed = snapshot()) => {
    baseline = confirmed
    store.remove()
    if (dirty()) flush()
  }
  watch(form, () => {
    if (!active) return
    clearTimeout(timer)
    timer = setTimeout(flush, 500)
  }, { deep: true })
  function leave() {
    if (token !== getToken(kind)) return true
    flush()
    return !dirty() || window.confirm('有未提交的修改，确定离开？')
  }
  if (kind === 'client') {
    onBeforeRouteLeave(leave)
    onBeforeRouteUpdate((to, from) => to.path === from.path || leave())
  }
  const suspend = () => { active = false; clearTimeout(timer) }
  if (typeof subject === 'function') {
    watch(subject, next => {
      flush()
      store = draftStore(kind, id, next)
      if (!active) return
      Object.assign(form, JSON.parse(baseline) as T)
      start()
    }, { flush: 'sync' })
  }
  registerDraftEvents(kind, flush, suspend, () => dirty() && token === getToken(kind))
  return { start, saved, dirty, suspend, active: () => active && token === getToken(kind) }
}

function registerDraftEvents(kind: AuthKind, flush: () => void, suspend: () => void, dirty: () => boolean) {
  const expired = (event: Event) => {
    if ((event as CustomEvent).detail === kind) { flush(); suspend() }
  }
  const unload = (event: BeforeUnloadEvent) => {
    flush()
    if (kind === 'client' && dirty()) { event.preventDefault(); event.returnValue = '' }
  }
  window.addEventListener('beforeunload', unload)
  window.addEventListener('yuzhua:expired', expired)
  window.addEventListener('yuzhua:identity', suspend)
  document.addEventListener('visibilitychange', flush)
  onBeforeUnmount(() => {
    flush()
    window.removeEventListener('beforeunload', unload)
    window.removeEventListener('yuzhua:expired', expired)
    window.removeEventListener('yuzhua:identity', suspend)
    document.removeEventListener('visibilitychange', flush)
  })
}
