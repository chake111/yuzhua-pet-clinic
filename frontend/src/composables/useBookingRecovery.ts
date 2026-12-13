import { confirmation } from '../utils/confirmation.ts'
import { getCurrentScope, onScopeDispose, ref, shallowRef, type Ref } from 'vue'
import { getToken } from '../utils/token.ts'
import { cancelAppointment, createAppointment, resolveAppointment } from '../api/user.ts'
import type { AppointmentVo } from '../api/types.ts'
import { bookingIntent, type BookingInput, type BookingIntent } from '../domain/bookingIntent.ts'

export function useBookingRecovery(account: number | undefined, onCreated: (order: AppointmentVo) => void) {
  const intent = bookingIntent(account)
  const pending = shallowRef(intent.read())
  const order = shallowRef<AppointmentVo | null>(null)
  const checking = ref(false)
  const notice = ref('')
  const clear = () => {
    if (pending.value) intent.clear(pending.value)
    pending.value = null
    order.value = null
    notice.value = ''
  }
  async function lookup() {
    if (checking.value || !pending.value) return
    checking.value = true
    try {
      const result = await resolveAppointment(pending.value.key)
      order.value = result ?? null
      notice.value = !result ? '尚未查到原单，可继续核对或按原内容重试。' : ''
      if (result && (result.status !== 0 || result.payStatus !== 0)) {
        clear()
      }
    } catch {
      notice.value = '暂时无法核对，请稍后重试。'
    } finally { checking.value = false }
  }
  async function send(input: BookingInput, summary: string) {
    pending.value = intent.start(input, summary)
    try {
      const result = await createAppointment(input, { headers: { 'Idempotency-Key': pending.value.key } })
      order.value = result
      if (result.status !== 0 || result.payStatus !== 0) clear()
      onCreated(result)
    } catch (error) {
      const code = (error as { code?: number })?.code
      if (code && [400, 403, 404, 409, 429].includes(code)) clear()
      else await lookup()
      throw error
    }
  }
  const state = { pending, order, checking, notice, lookup, send, clear, intent }
  return { ...state, ...recoveryActions(state) }
}

function recoveryActions(state: {
  pending: Ref<BookingIntent | null>
  order: Ref<AppointmentVo | null>
  checking: Ref<boolean>
  notice: Ref<string>
  lookup: () => Promise<void>
  clear: () => void
  intent: ReturnType<typeof bookingIntent>
}) {
  const { pending, order, checking, notice, lookup, clear, intent } = state
  async function retry() {
    if (checking.value || !pending.value) return
    await lookup()
    if (order.value || !pending.value) return
    const original = intent.retry(pending.value)
    if (!original) {
      notice.value = '原表单已过期，请核对我的预约后再另约。'
      return
    }
    checking.value = true
    try {
      order.value = await createAppointment(original, { headers: { 'Idempotency-Key': pending.value.key } })
    } catch {
      notice.value = '原订单还未确认，请继续核对。'
    } finally { checking.value = false }
  }
  let disposed = false
  if (getCurrentScope()) onScopeDispose(() => { disposed = true })

  async function confirmAction(action: 'cancel' | 'another') {
    const original = pending.value
    const target = order.value
    const account = getToken('client')
    if (!original || checking.value || disposed || (action === 'cancel' && !target)) return
    checking.value = true
    try {
      const accepted = action === 'cancel'
        ? await confirmation.ask('确定取消这笔未付款的原预约？', '取消原单')
        : await confirmation.ask('另约会新建订单。原预约如已成立仍然有效，确定继续？', '另约一次')
      if (!accepted || disposed || getToken('client') !== account || pending.value !== original || order.value !== target) return
      if (action === 'cancel' && target) await cancelAppointment(target.id)
      if (pending.value === original) clear()
    } finally { checking.value = false }
  }

  return { retry, cancel: () => confirmAction('cancel'), another: () => confirmAction('another') }
}
