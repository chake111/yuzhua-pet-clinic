import { reactive, ref, toRef, watch } from 'vue'
import { useFormDraft } from './useFormDraft.ts'

interface PetForm {
  petId: number | null
  symptom: string
  images: string
}

export function usePetDraft(form: PetForm, subject: string, account?: number) {
  const shareHistory = ref(false)
  const shareSummary = ref(false)
  const details = reactive({ symptom: toRef(form, 'symptom'), images: toRef(form, 'images') })
  const draft = useFormDraft(details, () => subject + ':pet:' + (form.petId ?? 'none'), account)
  watch(() => form.petId, () => {
    shareHistory.value = false
    shareSummary.value = false
  }, { flush: 'sync' })
  return { draft, shareHistory, shareSummary }
}
