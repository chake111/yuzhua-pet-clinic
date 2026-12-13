<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { ButtonInstance } from 'element-plus'
import type { AppointmentVo, Schema } from '@/api/types'
import { appointmentDetail, payAppointment, createPayment, paymentDetail } from '@/api/user'
import { money, paymentChannelName, toDate, visitTimeRange } from '@/utils/format'
import {
  canSubmitPayment, formatPayCountdown, needPayment, parsePayDeadlineMs, remainingPaySeconds
} from '@/domain/paymentDeadline'
import { PERIOD, text } from '@/utils/dict'
import logo from '@/assets/logo.svg'

const router = useRouter()
const props = defineProps<{
  modelValue?: boolean
  order?: AppointmentVo | null
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  closed: []
}>()
const current = ref<AppointmentVo | null>(null)
const busy = ref(false)
const success = ref(false)
const error = ref('')
const uncertain = ref(false)
const now = ref(Date.now())
const primary = ref<ButtonInstance>()
let timer: ReturnType<typeof setInterval> | undefined

const attempt = ref<Schema<'PaymentVo'> | null>(null)
// 原因: 兼容未返回渠道字段的旧版预约响应。
const channel = computed(() => current.value?.paymentChannel ?? 'MOCK')
const openingCheckout = computed(() => current.value?.paymentEnabled && channel.value === 'MOCK')
const paymentLabel = computed(() => {
  if (busy.value) return openingCheckout.value ? '正在跳转…' : '正在支付…'
  const label = openingCheckout.value ? '去收银台' : error.value ? '重新支付' : '确认支付'
  return label + ' ' + money(current.value?.amount)
})
let sequence = 0
let querying = false
let pollAfter = 0
let skew = 0

const shouldPoll = () => !success.value && !querying && !document.hidden && Date.now() >= pollAfter

async function refreshPayment(): Promise<void> {
  const number = attempt.value?.payNo
  if (!number || !shouldPoll()) return
  querying = true
  pollAfter = Date.now() + 2500
  const generation = sequence
  try {
    const detail = await paymentDetail(number)
    if (generation !== sequence || attempt.value?.payNo !== number) return
    success.value = detail.status === 'PAID' && !detail.refundStatus
    if (detail.refundStatus || detail.status === 'CLOSED') {
      attempt.value = null
      uncertain.value = true
      error.value = detail.refundStatus ? '付款已退回或正在退款，请查看预约详情。' : '支付已关闭，请查看预约详情。'
    } else {
      error.value = ''
    }
  } catch {
    if (generation === sequence) error.value = '暂时未能核实付款结果，正在继续查询。'
  } finally {
    querying = false
  }
}

const deadline = computed(() => parsePayDeadlineMs(current.value?.payDeadline))
const allowed = computed(() => canSubmitPayment(current.value, now.value))
const remaining = computed(() => remainingPaySeconds(current.value, now.value))
const countdown = computed(() => formatPayCountdown(remaining.value * 1000))
const price = computed<[string, string]>(() => {
  const parts = money(current.value?.amount).replace('¥ ', '').split('.')
  return [parts[0] ?? '0', parts[1] ?? '00']
})
const unavailable = computed(() => {
  if (success.value || busy.value || uncertain.value) return ''
  if (current.value?.paymentEnabled && channel.value === 'UNAVAILABLE') return '收银台暂不可用，请稍后从我的预约继续付款。'
  if (!Number.isFinite(deadline.value)) return '未获取到支付截止时间，请查看预约确认状态。'
  if (!needPayment(current.value)) return '订单状态已变更，请查看预约。'
  return allowed.value ? '' : '支付时间已结束，请查看预约状态。'
})

watch(() => props.modelValue, (open) => {
  if (timer !== undefined) clearInterval(timer)
  sequence++
  attempt.value = null
  if (!open) return
  current.value = props.order ?? null
  success.value = props.order?.payStatus === 1
  error.value = ''
  uncertain.value = false
  const stamp = parsePayDeadlineMs(current.value?.serverTime)
  skew = Number.isFinite(stamp) ? stamp - Date.now() : 0
  now.value = Date.now() + skew
  timer = setInterval(() => { now.value = Date.now() + skew; void refreshPayment() }, 1000)
}, { immediate: true })
onBeforeUnmount(() => {
  sequence++
  if (timer !== undefined) clearInterval(timer)
})

function close(): void {
  if (!busy.value) emit('update:modelValue', false)
}
function beforeClose(done: () => void): void {
  if (!busy.value) done()
}
async function focusPrimary(): Promise<void> {
  await nextTick()
  primary.value?.ref?.focus()
}
const canPay = () => !busy.value && !success.value && !uncertain.value && allowed.value && !unavailable.value && !attempt.value
async function startCheckout(orderId: number): Promise<void> {
  const chosen = channel.value
  if (chosen !== 'ALIPAY' && chosen !== 'MOCK') return
  const generation = sequence
  const payment = await createPayment(orderId, chosen)
  if (generation !== sequence) return
  if (payment.channel !== chosen || payment.appointmentId !== orderId) {
    uncertain.value = true
    error.value = '支付信息与预约不符，请回到预约核对。'
    return
  }
  if (chosen === 'MOCK' && payment.status === 'PENDING' && !payment.refundStatus) {
    const url = payment.checkoutUrl
    if (!url || !/^\/pay-mock\/checkout\/[0-9a-f]{48}$/.test(url)) {
      error.value = '收银台暂不可用，请稍后重试。'
      return
    }
    // 原因: 浏览器返回时打开已创建的预约，避免再次提交挂号。
    if (router.currentRoute.value.name === 'book') await router.replace('/order/' + orderId)
    window.location.assign(url)
    return
  }
  attempt.value = payment
  pollAfter = 0
  await refreshPayment()
}

async function pay(): Promise<void> {
  now.value = Date.now() + skew
  const orderId = current.value?.id
  if (!orderId || !canPay()) return
  busy.value = true
  error.value = ''
  try {
    if (current.value?.paymentEnabled) {
      await startCheckout(orderId)
      return
    }
    await payAppointment(orderId, { silent: true })
    success.value = true
  } catch (cause: unknown) {
    // 原因: 支付请求响应丢失时后端可能已入账，提供重试前先回查订单真实支付状态
    try {
      current.value = await appointmentDetail(orderId, { silent: true })
      success.value = current.value?.payStatus === 1
      if (!success.value) {
        const err = cause as { code?: unknown; message?: unknown } | null
        error.value = typeof err?.code === 'number' && typeof err.message === 'string'
          ? err.message
          : '支付请求未完成，请重试。'
      }
    } catch {
      uncertain.value = true
      error.value = '暂时无法确认支付结果，请查看预约后确认。'
    }
  } finally {
    busy.value = false
    now.value = Date.now() + skew
    await focusPrimary()
  }
}
</script>

<template>
  <el-dialog :model-value="modelValue" class="payment-ticket" width="min(432px, calc(100vw - 32px))"
    align-center :show-close="false" :close-on-click-modal="false" :close-on-press-escape="!busy"
    :before-close="beforeClose" @update:model-value="emit('update:modelValue', $event)"
    @closed="emit('closed')" @opened="focusPrimary">
    <template #header="{ titleId }">
      <div class="ticket-brand"><img :src="logo" alt="" width="25" height="25" decoding="async" />到院预约</div>
      <h2 :id="titleId">{{ success ? '预约已生效' : '确认这次就诊' }}</h2>
      <el-button class="ticket-close pc-control" aria-label="关闭支付弹窗" :disabled="busy" @click="close">×</el-button>
    </template>
    <template v-if="current">
      <section class="ticket-visit" aria-label="就诊信息">
        <div class="ticket-summary">
          <div><h3>{{ current.petName || '就诊宠物' }}</h3><p>接诊医生 {{ current.doctorName || '—' }}</p></div>
          <div class="ticket-queue"><b>{{ String(current.queueNo ?? '—').padStart(2, '0') }}</b><span>排队号</span></div>
        </div>
        <div class="ticket-schedule"><span>就诊时段</span><div><b>{{ toDate(current.appointmentDate) }}</b><p>{{ text(PERIOD, current.period) }}<span v-if="current.startTime && current.endTime" class="ticket-time">{{ visitTimeRange(current.startTime, current.endTime) }}</span></p></div></div>
        <div class="ticket-order"><span>预约单号</span><b>{{ current.orderNo }}</b></div>
      </section>
      <section class="ticket-stub" aria-label="支付信息" :aria-busy="busy">
        <div class="ticket-total">
          <div><span>{{ success ? '已支付' : '挂号费用' }}</span><div class="ticket-money"><i>¥</i>{{ price[0] }}<small>.{{ price[1] }}</small></div></div>
          <div v-if="!success" class="ticket-clock"><span>支付剩余时间</span><b :class="{ urgent: remaining <= 60 }">{{ Number.isFinite(deadline) ? countdown : '—' }}</b></div>
        </div>

        <div v-if="!success && !unavailable && !uncertain" class="ticket-channel">
          <p v-if="!attempt" role="status">
            {{ paymentChannelName(channel) }} · 本次操作不会扣款
          </p>
          <template v-else>
            <img v-if="attempt.channel === 'ALIPAY' && attempt.checkoutUrl" :src="attempt.checkoutUrl" width="184" height="184" alt="使用支付宝扫码" />
            <p role="status">本次操作不会扣款。完成后，页面会自动更新。</p>
          </template>
        </div>
        <div class="ticket-feedback-slot">
        <Transition name="ticket-feedback" mode="out-in">
          <p v-if="success" key="success" class="ticket-feedback success" role="status"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4 10-10" /></svg>支付成功，可查看预约详情</p>
          <p v-else-if="unavailable || error" key="error" class="ticket-feedback error" role="alert">{{ unavailable || error }}</p>
          <p v-else-if="busy" key="busy" class="ticket-feedback" role="status">{{ openingCheckout ? '正在打开收银台…' : '正在确认支付结果，请稍候…' }}</p>
        </Transition>
        </div>
        <el-button v-if="success || unavailable || uncertain || attempt" ref="primary" class="ticket-primary pc-control" @click="close">查看预约</el-button>
        <el-button v-else ref="primary" class="ticket-primary pc-control" :disabled="busy" @click="pay"><span v-if="busy" class="ticket-spinner" aria-hidden="true" />{{ paymentLabel }}</el-button>
        <el-button v-if="!attempt && !success && !unavailable && !uncertain" class="ticket-later pc-control" :disabled="busy" @click="close">稍后支付</el-button>
      </section>
    </template>
  </el-dialog>
</template>

<style>
.el-dialog.payment-ticket{padding:0;border-radius:12px;overflow:hidden;color:var(--color-ink);background:transparent;box-shadow:none;filter:drop-shadow(0 2px 2px #0000000a) drop-shadow(0 20px 28px #0003);--el-dialog-margin-top:4vh}
.payment-ticket .el-dialog__header{padding:26px 30px 0;margin:0;position:relative;background:var(--color-canvas)}
.payment-ticket .el-dialog__body{padding:0;color:inherit;overflow-wrap:anywhere}
.payment-ticket h2{font:500 27px/1.4 SimSun,serif;letter-spacing:1px;margin:22px 0 0}
.ticket-brand{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--color-muted)}
.ticket-brand img{width:25px;height:25px}
.payment-ticket button{font:inherit;cursor:pointer}
.ticket-close{position:absolute;right:12px;top:12px;width:44px;height:44px;border:0;background:none;color:var(--color-muted);font-size:25px!important;border-radius:50%}
.ticket-visit{padding:0 30px 25px;display:flow-root;background:var(--color-canvas);mask:radial-gradient(circle at left bottom,transparent 11px,#000 11.8px) left/51% 100% no-repeat,radial-gradient(circle at right bottom,transparent 11px,#000 11.8px) right/51% 100% no-repeat}
.ticket-summary{display:flex;justify-content:space-between;align-items:center;gap:16px;margin:22px 0 19px}
.ticket-summary h3{margin:0;font-size:22px;font-weight:600}.ticket-summary p{margin:6px 0 0;font-size:14px;color:var(--color-muted);line-height:1.6}
.ticket-queue{flex:none;min-width:76px;padding-left:20px;border-left:1px solid var(--color-hairline-soft);text-align:center}
.ticket-queue b{display:block;font:42px/1.1 Consolas,monospace;letter-spacing:-2px}.ticket-queue span{display:block;margin-top:5px;color:var(--color-muted);font-size:13px;letter-spacing:2px}
.ticket-schedule{border-block:1px solid var(--color-hairline-soft);padding:15px 0;display:flex;align-items:center;justify-content:space-between;gap:12px}
.ticket-schedule>span,.ticket-order>span{flex:none;font-size:13px;color:var(--color-muted)}.ticket-schedule>div{text-align:right}.ticket-schedule b{font-size:16px;font-weight:600}.ticket-schedule p{font-size:14px;color:var(--color-muted);margin:5px 0 0;line-height:1.6}
.ticket-order{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:18px}.ticket-order b{font:14px/1.6 Consolas,monospace;color:var(--color-body);text-align:right}
.ticket-time{margin-left:6px;white-space:nowrap}
.ticket-stub{position:relative;background:var(--color-surface-soft);padding:26px 30px 18px;mask:radial-gradient(circle at left top,transparent 11px,#000 11.8px) left/51% 100% no-repeat,radial-gradient(circle at right top,transparent 11px,#000 11.8px) right/51% 100% no-repeat}
.ticket-stub:before{content:'';position:absolute;top:0;left:19px;right:19px;height:1.5px;background:repeating-linear-gradient(to right,#969696 0 5px,transparent 5px 10px);box-shadow:0 1px 0 #fff}
.ticket-total{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:21px}.ticket-total span{font-size:13px;color:var(--color-muted)}
.ticket-money{display:flex;align-items:baseline;font:40px/1.2 Consolas,monospace;letter-spacing:-1.7px;margin-top:5px}.ticket-money i{font-size:21px;font-style:normal;margin-right:4px}.ticket-money small{font-size:27px;letter-spacing:-1px}
.ticket-clock{text-align:right}.ticket-clock b{display:block;font:19px/1.4 Consolas,monospace;letter-spacing:1px;margin-top:6px}.ticket-clock .urgent{color:var(--color-danger-text)}
.ticket-primary{width:100%;min-height:50px;padding:12px;border:0;border-radius:6px;background:var(--color-action);color:white;font-weight:600!important;box-shadow:inset 0 1px 0 #ffffff26;transition:background .15s,transform .1s;display:flex;align-items:center;justify-content:center;gap:8px}
.ticket-primary:not(:disabled):hover{background:var(--color-action-hover)}.ticket-primary:not(:disabled):active{transform:scale(.99);background:var(--color-action-active)}
.payment-ticket .ticket-later{display:block;min-height:44px;margin:5px auto 0;border:0;background:none;color:var(--color-body);padding:8px 18px;font-size:14px!important}
.payment-ticket button:disabled{cursor:wait;opacity:.65}.payment-ticket button:focus-visible{outline:2px solid var(--color-ink);outline-offset:3px}
.payment-ticket .ticket-primary:disabled{opacity:1;background:var(--color-action-active)}
.ticket-channel{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:16px;margin-bottom:12px}
.ticket-channel p{flex-basis:100%;text-align:center;color:var(--color-muted)}
.ticket-feedback-slot{min-height:24px;margin-bottom:16px}
.ticket-feedback{font-size:14px;line-height:1.6;margin:0;color:var(--color-body);display:flex;gap:8px;align-items:center}.ticket-feedback.error{color:var(--color-danger-text)}.ticket-feedback.success{color:var(--color-success)}
.ticket-feedback svg{width:24px;height:24px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.ticket-feedback svg path{stroke-dasharray:30;animation:ticket-check .3s ease-out}
.ticket-feedback-enter-active,.ticket-feedback-leave-active{transition:opacity .16s,transform .16s}.ticket-feedback-enter-from,.ticket-feedback-leave-to{opacity:0;transform:translateY(4px)}
.ticket-spinner{width:16px;height:16px;border:2px solid #ffffff60;border-top-color:white;border-radius:50%;animation:ticket-spin .7s linear infinite}
@keyframes ticket-spin{to{transform:rotate(360deg)}}@keyframes ticket-check{from{stroke-dashoffset:30}to{stroke-dashoffset:0}}
@media(max-width:359px){.payment-ticket .el-dialog__header{padding:22px 20px 0}.ticket-visit{padding:0 20px 20px}.ticket-stub{padding:22px 20px 16px}.ticket-order{align-items:flex-start}.ticket-order b{max-width:155px}.ticket-money{font-size:34px}}
@media(max-width:400px){.ticket-feedback-slot{min-height:45px}}
@media(prefers-reduced-motion:reduce){.payment-ticket,.payment-ticket *{animation:none!important;transition:none!important}.ticket-primary:active{transform:none!important}}
</style>
