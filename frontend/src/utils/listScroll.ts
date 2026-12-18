import { nextTick } from 'vue'

export async function loadWithSavedScroll(load: () => Promise<unknown>): Promise<void> {
  const state = window.history.state as { scroll?: ScrollToOptions } | null
  const saved = state?.scroll
  const path = window.location.pathname
  await load()
  await nextTick()
  if (saved && window.location.pathname === path) window.scrollTo(saved)
}
