import { computed, ref, type Ref } from 'vue'

export type ViewPhase = 'initial' | 'refreshing' | 'ready' | 'empty' | 'failed'

export interface ViewPhaseInput {
  loading: boolean
  loadedOnce: boolean
  failed: boolean
  hasData: boolean
}

export interface ViewLoader {
  loading: Ref<boolean>
  loadedOnce: Ref<boolean>
  failed: Ref<boolean>
  refreshFailed: Readonly<Ref<boolean>>
  run: <T>(task: () => Promise<T>) => Promise<T | undefined>
  reset: () => void
}

export function resolveViewPhase(input: ViewPhaseInput): ViewPhase {
  if (input.loading) return input.loadedOnce ? 'refreshing' : 'initial'
  if (input.failed && !input.loadedOnce) return 'failed'
  return input.hasData ? 'ready' : 'empty'
}

export function createViewLoader(initialLoading = false): ViewLoader {
  const loading = ref(initialLoading)
  const loadedOnce = ref(false)
  const failed = ref(false)
  let requestId = 0

  async function run<T>(task: () => Promise<T>): Promise<T | undefined> {
    const id = ++requestId
    loading.value = true
    failed.value = false
    try {
      const value = await task()
      if (id !== requestId) return undefined
      loadedOnce.value = true
      loading.value = false
      return value
    } catch {
      if (id !== requestId) return undefined
      failed.value = true
      loading.value = false
      return undefined
    }
  }

  function reset(): void {
    requestId += 1
    loading.value = false
    loadedOnce.value = false
    failed.value = false
  }

  const refreshFailed = computed(() => loadedOnce.value && failed.value)
  return { loading, loadedOnce, failed, refreshFailed, run, reset }
}
