import { confirmation } from '../utils/confirmation.ts'
import { watch, type Ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

export function useDialogDirtyGuard(open: Ref<boolean>, snapshot: () => unknown) {
  let baseline = ''
  let revision = 0
  watch(open, show => {
    revision++
    if (show) baseline = JSON.stringify(snapshot())
  }, { flush: 'sync' })
  let confirming = false
  async function confirmDiscard() {
    if (confirming) return false
    const opened = revision
    const current = JSON.stringify(snapshot())
    if (!open.value || baseline === current) return true
    confirming = true
    try {
      const accepted = await confirmation.ask('有未保存的修改，确定放弃？', '放弃修改')
      return !!accepted && opened === revision && current === JSON.stringify(snapshot())
    } finally { confirming = false }
  }
  onBeforeRouteLeave(confirmDiscard)
  return async () => { if (await confirmDiscard()) open.value = false }
}
