import { confirmation } from '../utils/confirmation.ts'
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
  let revision = 0
  let preserveDraft = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const snapshot = () => JSON.stringify(form)
  const dirty = () => active && baseline !== snapshot()
  const flush = () => {
    clearTimeout(timer)
    if (!active || token !== getToken(kind) || (preserveDraft && !dirty())) return
    store.save(snapshot(), baseline)
  }
  async function start() {
    const current = ++revision
    baseline = snapshot()
    active = true
    const saved = store.read()
    preserveDraft = !!saved && saved.data !== baseline
    if (!saved || !preserveDraft) return
    const restore = await askRestore(saved.baseline !== baseline)
    if (current !== revision || !active || token !== getToken(kind) || dirty() || restore == null) return
    preserveDraft = false
    if (!restore || !applyDraft(form, saved.data)) store.remove()
  }
  const saved = (confirmed = snapshot()) => {
    revision++
    preserveDraft = false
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
    return !dirty() || confirmLeave(snapshot, () => revision)
  }
  if (kind === 'client') {
    onBeforeRouteLeave(leave)
    onBeforeRouteUpdate((to, from) => to.path === from.path || leave())
  }
  const suspend = () => { revision++; active = false; clearTimeout(timer) }
  if (typeof subject === 'function') watch(subject, next => {
    flush()
    store = draftStore(kind, id, next)
    if (!active) return
    Object.assign(form, JSON.parse(baseline) as T)
    void start()
  }, { flush: 'sync' })
  registerDraftEvents(kind, flush, suspend, () => dirty() && token === getToken(kind))
  return { start, saved, dirty, suspend, canRefresh: () => !preserveDraft && !dirty(), active: () => active && token === getToken(kind) }
}

function askRestore(changed: boolean) {
  const warning = changed ? '当前资料与上次填写时不同，请仔细核对。' : ''
  return confirmation.ask(warning + '检测到上次未保存的草稿，是否恢复？', '恢复草稿', '恢复', '放弃草稿')
}

function applyDraft<T extends object>(form: T, data: string) {
  try {
    const values = JSON.parse(data) as T
    for (const key of Object.keys(form) as (keyof T)[]) {
      if (Object.hasOwn(values, key)) form[key] = values[key]
    }
    return true
  } catch { return false }
}

async function confirmLeave(snapshot: () => string, revision: () => number) {
  const data = snapshot()
  const current = revision()
  const ok = await confirmation.ask('有未提交的修改，确定离开？', '离开页面')
  return !!ok && revision() === current && data === snapshot()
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
    suspend()
    window.removeEventListener('beforeunload', unload)
    window.removeEventListener('yuzhua:expired', expired)
    window.removeEventListener('yuzhua:identity', suspend)
    document.removeEventListener('visibilitychange', flush)
  })
}
