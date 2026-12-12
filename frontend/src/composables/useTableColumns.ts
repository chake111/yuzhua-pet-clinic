import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { visibleColumns } from '../utils/tableDensity.ts'

export function useTableColumns(columns: Array<[string, number]>) {
  const container = ref<HTMLElement>()
  const width = ref(1142)
  let observer: ResizeObserver | undefined
  watch(container, node => {
    observer?.disconnect()
    if (!node) return
    observer = new ResizeObserver(entries => {
      if (entries[0]) width.value = entries[0].contentRect.width
    })
    observer.observe(node)
  }, { flush: 'post' })
  onBeforeUnmount(() => observer?.disconnect())
  const keys = columns.map(([key, width]) => ({ key, width }))
  const visible = computed(() => visibleColumns(width.value - 3, keys))
  return { container, visible, pin: computed(() => width.value >= 450) }
}
