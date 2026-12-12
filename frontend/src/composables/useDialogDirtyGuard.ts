import { watch, type Ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

export function useDialogDirtyGuard(open: Ref<boolean>, snapshot: () => unknown) {
  let baseline = ''
  watch(open, show => {
    if (show) baseline = JSON.stringify(snapshot())
  })
  function confirmDiscard() {
    return !open.value || baseline === JSON.stringify(snapshot()) || window.confirm('有未保存的修改，确定放弃？')
  }
  onBeforeRouteLeave(confirmDiscard)
  return () => { if (confirmDiscard()) open.value = false }
}
