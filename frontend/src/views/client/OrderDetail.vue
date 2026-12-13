<script setup lang="ts">
import PaymentTicket from './components/PaymentTicket.vue'
import EmptyState from '@/components/EmptyState.vue'
import LoadFailure from '@/components/LoadFailure.vue'
import ImageGallery from '@/components/ImageGallery.vue'
import StatusChip from '@/components/StatusChip.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { ElMessageBox } from '@/utils/messageBox'
import type { AppointmentVo, MedicalRecordVo } from '@/api/types'
import {
  appointmentDetail, appointmentRecord, cancelAppointment, payAppointment
} from '@/api/user'
import { CONSULT_TYPE, PERIOD, text } from '@/utils/dict'
import { weekdayLabel } from '@/utils/clinicTime'
import { clinicAddress, money, toClock, toDate, toDateTime, visitTimeRange } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import { deriveAppointmentViewState } from '@/domain/appointmentViewState'
import { formatPayCountdown, remainingPaySeconds } from '@/domain/paymentDeadline'

type RailStepState = 'done' | 'now' | 'todo' | 'skip' | 'stop' | 'bad'

interface RailStep {
  label: string
  state: RailStepState
}

type OrderNoticeAction =
  | { kind: 'action'; onClick: () => void; label: string }

interface OrderNotice {
  tone: string
  lead?: string
  body: string
  cd?: boolean
  action?: OrderNoticeAction | null
}

interface OrderOp {
  label: string
  kind: 'primary' | 'secondary'
  to: string
}

const route = useRoute()
const id = Number(route.params.id)
const order = ref<AppointmentVo | null>(null)
const record = ref<MedicalRecordVo | null>(null)
const loader = createViewLoader(true)
const phase = computed(() =>
  resolveViewPhase({
    loading: loader.loading.value,
    loadedOnce: loader.loadedOnce.value,
    failed: loader.failed.value,
    hasData: Boolean(order.value)
  })
)
const action = ref('')
const busy = computed(() => !!action.value)
let pollAt = Date.now() + 5000
let pollCount = 0
async function copyOrder(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    ElMessage.success('订单号已复制')
  } catch { ElMessage.warning('请长按订单号复制') }
}
let timer: ReturnType<typeof setInterval> | null = null
let expiryRefresh = 0
let expiryAttempts = 0

const images = computed(() => (order.value?.images || '').split(',').filter(Boolean))
const now = ref(Date.now())
const viewState = computed(() => order.value ? deriveAppointmentViewState(order.value, now.value) : null)
const needPay = computed(() => viewState.value?.needsPayment ?? false)
const paymentAllowed = computed(() => viewState.value?.canPay ?? false)
const overdue = computed(() => viewState.value?.paymentExpired ?? false)
const verdict = computed(() => {
  if (overdue.value) return { text: '支付已超时', tone: 'danger', note: '已过支付时限' }
  if (viewState.value?.stage === 'cancelled') return { text: '已取消', tone: 'terminated', note: cancelByLabel.value }
  if (viewState.value?.stage === 'no-show') return { text: '未到诊', tone: 'terminated', note: '这次预约已过就诊时段' }
  return null
})
const queueLabel = computed(() => (viewState.value?.closed ? '原排队号' : '排队号'))
const doctorMeta = computed(() =>
  [order.value?.doctorTitle, order.value?.departmentName].filter(Boolean).join(' · ')
)
const petMeta = computed(() =>
  [order.value?.petSpecies, order.value?.petBreed || '品种未填'].filter(Boolean).join(' · ')
)
const slotRange = computed(() => visitTimeRange(order.value?.startTime, order.value?.endTime))

const dateParts = computed(() => {
  const raw = toDate(order.value?.appointmentDate)
  if (!raw) return { year: '', md: '—', week: '' }
  const [y = '', m = '', d = ''] = raw.split('-')
  return { year: y, md: `${m}.${d}`, week: weekdayLabel(raw, 'short') }
})

const leftSeconds = computed(() => remainingPaySeconds(order.value, now.value))
const missingDeadline = computed(() => needPay.value && !order.value?.payDeadline)
const countdown = computed(() => formatPayCountdown(leftSeconds.value * 1000))

function buildActiveRail(view: ReturnType<typeof deriveAppointmentViewState>): RailStep[] {
  const payLabel = view.payment === 'refunded' ? '已退款' : view.payment === 'paid' ? '已支付' : '待支付'
  const paidState: RailStepState = view.payment === 'unpaid' ? 'skip' : 'done'
  if (view.stage === 'pending') {
    return [
      { label: payLabel, state: view.payment === 'unpaid' ? 'now' : 'done' },
      { label: '待接诊', state: view.payment === 'unpaid' ? 'todo' : 'now' },
      { label: '就诊中', state: 'todo' },
      { label: '已完成', state: 'todo' }
    ]
  }
  if (view.stage === 'accepted') {
    return [
      { label: payLabel, state: paidState },
      { label: '待接诊', state: 'done' },
      { label: '就诊中', state: 'now' },
      { label: '已完成', state: 'todo' }
    ]
  }
  if (view.stage === 'completed') {
    return [
      { label: payLabel, state: paidState },
      { label: '待接诊', state: 'done' },
      { label: '就诊中', state: 'done' },
      { label: '已完成', state: 'now' }
    ]
  }
  return [
    { label: payLabel, state: 'todo' },
    { label: '待接诊', state: 'todo' },
    { label: '就诊中', state: 'todo' },
    { label: '已完成', state: 'todo' }
  ]
}

const rail = computed<RailStep[]>(() => {
  const view = viewState.value
  if (!view) return []
  // 原因: 终态仅保留已发生节点，防止将已超时/已取消订单渲染出不可达的后续步骤
  if (overdue.value) {
    return [
      { label: '已下单', state: 'done' },
      { label: '支付超时', state: 'bad' }
    ]
  }
  if (view.closed) {
    const first: RailStep = order.value?.refundStatus || view.payment === 'paid' || view.payment === 'refunded'
      ? { label: '已支付', state: 'done' }
      : { label: '未支付', state: 'skip' }
    return [first, { label: view.statusText, state: 'stop' }]
  }
  if (order.value?.handoverPending) return [{ label: '已支付', state: 'done' }, { label: '停诊待交接', state: 'now' }]
  return buildActiveRail(view)
})

const cancelByLabel = computed(() => {
  if (order.value?.payStatus === 0 && order.value.refundStatus) return '预约未生效，款项进入原路退款流程'
  const by = order.value?.cancelBy
  if (by === 'USER') return '你取消了预约'
  if (by === 'DOCTOR') return '医生取消了预约'
  if (by === 'CLINIC') return '院方停诊，预约已取消'
  if (by === 'ADMIN') return '医院取消了预约'
  if (by === 'SYSTEM') return '超时未支付，系统自动取消'
  return '预约已取消'
})

const payOpen = ref(false)
function paymentNotice(o: AppointmentVo): OrderNotice {
  if (o.paymentState === 'VERIFYING') return { tone: 'warning', body: '正在核实原支付，最多保留号源两分钟。请勿重复付款。' }
  if (missingDeadline.value) {
    return { tone: 'warning', lead: '暂时无法支付', body: '没有获取到支付截止时间，请稍后刷新重试。' }
  }
  if (overdue.value) {
    return { tone: 'danger', body: '系统正在取消这笔预约并退回号源，本页会自动刷新为最新状态。' }
  }
  return {
    tone: 'warning',
    lead: `请在 ${toDateTime(o.payDeadline)} 前完成支付`,
    body: '本次操作不会扣款。超时未支付，系统将取消预约并释放号源。'
  }
}

function cancelNotice(o: AppointmentVo): OrderNotice {
  const parts: string[] = []
  if (o.refundStatus === 'PENDING') parts.push('原路退款中，可以另约。 ')
  if (o.refundStatus === 'MANUAL') parts.push('退款需要人工核实，请联系院方。 ')
  if (o.cancelTime) parts.push(`取消于 ${toDateTime(o.cancelTime)}。`)
  if (viewState.value?.payment === 'refunded' || o.refundStatus === 'REFUNDED') parts.push(`已支付的 ${money(o.amount)} 已原路退回。`)
  if (o.cancelReason && !(o.payStatus === 0 && o.refundStatus && o.cancelBy === 'SYSTEM')) parts.push(`原因：${o.cancelReason}`)
  return { tone: 'terminated', body: parts.join('') }
}

const notice = computed<OrderNotice | null>(() => {
  const o = order.value
  const view = viewState.value
  if (!o || !view) return null
  if (o.handoverPending) return { tone: 'quiet', body: '本次门诊已停诊，请联系前台确认就诊安排。取消后，您可以在这里查看退款进度。' }
  if (view.needsPayment) return paymentNotice(o)
  if (view.canCancel) {
    if (o.checkedInAt) return { tone: 'quiet', body: '已报到，请等候接诊。' }
    if (o.checkinOpenAt && o.checkinDeadline) {
      const end = toDate(o.checkinOpenAt) === toDate(o.checkinDeadline) ? toClock(o.checkinDeadline) : toDateTime(o.checkinDeadline)
      return { tone: 'quiet', body: '请在 ' + toDateTime(o.checkinOpenAt) + ' 至 ' + end + ' 到院报到。', action: { kind: 'action', label: '取消预约', onClick: () => { void cancel() } } }
    }
    return { tone: 'quiet', body: '到院后请按排队号就诊。', action: { kind: 'action', label: '取消预约', onClick: () => { void cancel() } } }
  }
  if (view.stage === 'accepted') {
    return {
      tone: 'quiet',
      body: '医生已接诊，请配合完成本次诊疗。'
    }
  }
  if (view.canReview) {
    return { tone: 'quiet', lead: '本次就诊已完成', body: '给这次就诊写个评价，帮助其他宠物主人了解这位医生。' }
  }
  if (view.stage === 'cancelled') return cancelNotice(o)
  if (view.stage === 'no-show') {
    return { tone: 'terminated', body: '系统没有记录到诊。需要继续就诊时，可以重新预约。' }
  }
  return null
})

const payLine = computed(() => {
  const o = order.value
  if (!o) return ''
  if (o.refundStatus === 'REFUNDED') return '已退款'
  if (o.refundStatus === 'PENDING') return '原路退款中'
  if (o.refundStatus === 'MANUAL') return '退款待核实'
  if (viewState.value?.payment === 'paid') return o.payTime ? `已支付 · ${toDateTime(o.payTime)}` : '已支付'
  if (viewState.value?.payment === 'refunded') return '已退款'
  return '未支付'
})
const payLineTone = computed(() => 'muted')

const ops = computed<OrderOp[]>(() => {
  const o = order.value
  const view = viewState.value
  if (!o || !view) return []
  const list: OrderOp[] = []
  if (view.stage === 'accepted') {
    if (view.hasMedicalRecord) list.push({ label: '查看病历', kind: 'secondary', to: `/record/${o.recordId}` })
  } else if (view.stage === 'completed') {
    // 原因: 病历卡片已提供查看病历入口，页尾动作区仅保留主操作评价/再次预约
    if (view.canReview) {
      list.push({ label: '评价本次就诊', kind: 'primary', to: `/review/${o.id}` })
    } else {
      list.push({ label: '再次预约', kind: 'primary', to: `/book/${o.doctorId}?petId=${o.petId}` })
    }
  } else if (view.closed) {
    list.push({ label: '再次预约', kind: 'primary', to: `/book/${o.doctorId}?petId=${o.petId}` })
  }
  return list
})

async function load(): Promise<void> {
  const res = await loader.run(async () => {
    const detail = await appointmentDetail(id)
    // 原因: 医生尚未写病历时接口返回空 data，降级为 null 渲染空病历状态
    const rec = (await appointmentRecord(id).catch(() => null)) || null
    return { detail, rec }
  })
  if (!res) return
  order.value = res.detail
  record.value = res.rec
}

async function pay(): Promise<void> {
  if (busy.value || !paymentAllowed.value) return
  if (order.value?.paymentEnabled) {
    payOpen.value = true
    return
  }
  action.value = 'pay'
  try {
    await payAppointment(id)
    ElMessage.success('支付成功，预约已生效')
    await load()
  } catch {
    // 原因: 请求层已提示失败原因，此处保留当前订单状态供重试
  } finally {
    action.value = ''
  }
}

async function cancel(): Promise<void> {
  if (busy.value || !viewState.value?.canCancel) return
  action.value = 'cancel'
  try {
    const tip = viewState.value.payment === 'paid' && order.value
      ? `取消后号源会退回，已支付的 ${money(order.value.amount)} 将原路退回。`
      : '取消后号源会退回，本次预约作废。'
    const result = await ElMessageBox.prompt(tip + '如需改期，请取消后重新挂号。', '取消这次预约？', {
      inputPlaceholder: '取消原因（选填）',
      confirmButtonText: '确认取消',
      cancelButtonText: '再想想',
      inputValidator: (v: string) => ((v || '').length > 200 ? '取消原因不超过 200 字' : true)
    }).catch(() => null)
    if (!result) return
    await cancelAppointment(id, { reason: result.value || undefined })
    ElMessage.success('预约已取消，号源已退回')
    await load()
  } catch {
    // 原因: 请求层已提示失败原因，此处保留当前预约状态与操作入口
  } finally {
    action.value = ''
  }
}

onMounted(() => {
  void load()
  timer = setInterval(() => {
    now.value = Date.now()
    if (document.hidden || loader.loading.value) return
    if (((order.value?.status === 0 && order.value.payStatus === 1) || order.value?.refundStatus === 'PENDING') && now.value >= pollAt) {
      pollAt = now.value + (++pollCount < 6 ? 5000 : 30000)
      void load()
    }
    if (needPay.value && !paymentAllowed.value && !loader.loading.value && now.value - expiryRefresh >= (expiryAttempts < 6 ? 5000 : 30000)) {
      expiryRefresh = now.value
      expiryAttempts++
      void load()
    }
  }, 1000)
})
onBeforeUnmount(() => {
  if (timer !== null) clearInterval(timer)
})
</script>

<template>
  <div class="pc-narrow detail" :class="{ 'has-cta': Boolean(order) && needPay && !overdue }" :aria-busy="loader.loading.value">
    <h1 class="sr-only">预约详情</h1>
    <LoadFailure v-if="phase === 'failed'" @retry="load" />
    <div v-else-if="phase === 'initial'" class="sk-order" aria-hidden="true">
      <div class="sk-order-hero">
        <el-skeleton-item class="sk sk-order-date" />
        <div class="sk-order-slot">
          <el-skeleton-item class="sk sk-line sk-w-65" />
          <el-skeleton-item variant="caption" class="sk sk-line-sm" />
        </div>
      </div>
      <div class="sk-order-status">
        <el-skeleton-item class="sk sk-pill sk-order-chip" />
        <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-25" />
      </div>
      <div class="sk-rail">
        <div v-for="i in 4" :key="i" class="sk-rail-step">
          <el-skeleton-item variant="circle" class="sk sk-circle sk-rail-dot" />
          <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-65" />
        </div>
      </div>
      <el-skeleton-item class="sk sk-order-notice" />
      <div class="sk-order-sec">
        <el-skeleton-item class="sk sk-line sk-w-25" />
        <div v-for="i in 4" :key="i" class="sk-order-fact">
          <el-skeleton-item variant="caption" class="sk sk-line-sm" />
          <el-skeleton-item class="sk sk-line sk-w-65" />
        </div>
      </div>
      <div class="sk-order-sec">
        <el-skeleton-item class="sk sk-line sk-w-25" />
        <el-skeleton-item class="sk sk-line" />
        <el-skeleton-item class="sk sk-line sk-w-75" />
      </div>
    </div>
    <template v-else-if="order">
      <div :class="{ 'pc-refreshing': phase === 'refreshing' }">
      <section class="hero" :class="{ 'hero-verdict': verdict }">
        <template v-if="verdict">
          <div class="verdict" :class="`t-${verdict.tone}`">
            <b>{{ verdict.text }}</b>
            <span>{{ verdict.note }}</span>
          </div>
          <div class="when">
            <b>{{ dateParts.md }} {{ dateParts.week }}</b>
            <span>{{ text(PERIOD, order.period) }}&nbsp;<template v-if="slotRange">{{ slotRange }}</template></span>
          </div>
        </template>
        <template v-else>
          <div class="date">
            <span class="yr">{{ dateParts.year }}</span>
            <b>{{ dateParts.md }}</b>
            <span class="wd">{{ dateParts.week }}</span>
          </div>
          <div class="slot">
            <b>{{ text(PERIOD, order.period) }}</b>
            <span v-if="slotRange">{{ slotRange }}</span>
          </div>
        </template>
      </section>

      <div v-if="route.hash === '#receipt' && order.payStatus === 1 && order.status === 0 && !order.handoverPending && !order.refundStatus"
           class="receipt" role="status">支付成功，预约已生效</div>
      <div class="statusline">
        <StatusChip v-if="!verdict" :tone="viewState?.statusTone">{{ viewState?.statusText }}</StatusChip>
        <span class="sub">{{ text(CONSULT_TYPE, order.consultType) }}</span>
        <span v-if="order.queueNo" class="queue">{{ queueLabel }}<b>{{ order.queueNo }}</b></span>
      </div>

      <PaymentTicket v-model="payOpen" :order="order" @closed="load" />
      <router-link v-if="order.status === 3 && ['CLINIC', 'DOCTOR', 'ADMIN'].includes(order.cancelBy ?? '')" class="go"
        :to="{ path: '/doctors', query: { petId: order.petId, departmentId: order.departmentId, serviceItemId: order.serviceItemId } }">改约同科室、同服务的其他医生</router-link>
      <ol class="rail" :class="`t-${viewState?.statusTone}`" :style="{ '--steps': rail.length }" aria-label="预约进度">
        <li
          v-for="(step, i) in rail"
          :key="`${step.label}-${i}`"
          :class="step.state"
          :aria-current="step.state === 'now' ? 'step' : undefined"
        >{{ step.label }}</li>
      </ol>

      <p v-if="notice" class="notice" :class="`t-${notice.tone}`">
        <b v-if="notice.lead">{{ notice.lead }}</b>
        <span>{{ notice.body }}<template v-if="notice.cd"> 剩余 <span class="cd">{{ countdown }}</span>。</template></span>
        <el-button v-if="notice.action?.kind === 'action'" class="notice-link pc-control" @click="notice.action.onClick()">{{ notice.action.label }}</el-button>
      </p>

      <h2 class="sec">就诊信息</h2>
      <dl class="facts">
        <div v-if="order.addressSnapshot || order.currentAddress" class="row">
          <dt>预约院区</dt>
          <dd>{{ order.clinicName }} · {{ clinicAddress(order.addressSnapshot || order.currentAddress) }}
            <p v-if="order.currentAddress && order.addressSnapshot && clinicAddress(order.currentAddress) !== clinicAddress(order.addressSnapshot)" role="alert">
              现址已变更为 {{ clinicAddress(order.currentAddress) }}，请出发前联系院方核实。
            </p>
            <a v-if="order.clinicPhone && /^\+?[\d -]+$/.test(order.clinicPhone)" :href="'tel:' + order.clinicPhone">{{ order.clinicPhone }}</a>
          </dd>
        </div>
        <div v-if="order.serviceName" class="row"><dt>预约服务</dt><dd>{{ order.serviceName }}</dd></div>
        <div class="row">
          <dt>医生</dt>
          <dd class="doc">
            <el-avatar :size="32" :src="$imageUrl(order.doctorAvatar)" alt="">{{ order.doctorName?.[0] }}</el-avatar>
            <span class="n">
              <b>{{ order.doctorName }}</b>
              <em v-if="doctorMeta">{{ doctorMeta }}</em>
            </span>
            <router-link :to="`/doctor/${order.doctorId}`" class="go">医生主页</router-link>
          </dd>
        </div>
        <div class="row">
          <dt>宠物</dt>
          <dd class="pet">
            <el-avatar :size="28" shape="square" :src="$imageUrl(order.petAvatar)" alt="">{{ order.petName?.[0] }}</el-avatar>
            <b>{{ order.petName }}</b>
            <em>{{ petMeta }}</em>
          </dd>
        </div>
        <div class="row">
          <dt>下单时间</dt>
          <dd class="tnum">{{ toDateTime(order.createTime) }}</dd>
        </div>
        <div class="row">
          <dt>预约单号 <el-button link @click="copyOrder(order.orderNo || '')">复制</el-button></dt>
          <dd class="mono">{{ order.orderNo }}</dd>
        </div>
      </dl>

      <h2 class="sec">
        病情描述
        <em v-if="images.length">附图 {{ images.length }} 张</em>
      </h2>
      <p class="sym" :class="{ empty: !order.symptom }">{{ order.symptom || '未填写病情描述' }}</p>
      <ImageGallery v-if="images.length" class="pics" :urls="images" :size="76" label="病情描述附图" />

      <h2 class="sec">费用</h2>
      <div class="fee">
        <span>问诊费</span>
        <div class="amt">
          <b>{{ money(order.amount) }}</b>
          <em :class="payLineTone">{{ payLine }}</em>
        </div>
      </div>

      <template v-if="record">
        <h2 class="sec">
          本次病历
          <em v-if="viewState?.isReviewed">已评价</em>
        </h2>
        <div class="rec">
          <div class="rec-row"><span>诊断</span><b>{{ record.diagnosis || '—' }}</b></div>
          <div class="rec-row"><span>就诊日期</span><b>{{ toDate(record.visitDate) }}</b></div>
          <router-link :to="`/record/${record.id}`" class="rec-link">查看完整病历与处方 →</router-link>
        </div>
      </template>

      <div v-if="ops.length" class="ops">
        <router-link
          v-for="op in ops"
          :key="op.label"
          :to="op.to"
          custom
          v-slot="{ href, navigate }"
        >
          <el-button
            tag="a"
            :href="href"
            :type="op.kind === 'primary' ? 'primary' : 'default'"
            size="large"
            :class="{ 'op-main': op.kind === 'primary' }"
            @click="navigate"
          >{{ op.label }}</el-button>
        </router-link>
      </div>
      </div>

      <div v-if="needPay && !overdue" class="pay-bar pc-cta-bar" role="region" aria-label="预约支付">
        <div class="sum">
          <span>待支付</span>
          <b>{{ money(order.amount) }}</b>
          <span v-if="paymentAllowed" class="cd">剩余 {{ countdown }}</span>
          <span v-else class="cd over">缺少支付截止时间</span>
        </div>
        <div class="pay-actions">
          <el-button v-if="overdue" link :loading="loader.loading.value" @click="load">刷新状态</el-button>
          <el-button link :disabled="busy" @click="cancel">取消预约</el-button>
          <el-button
            type="primary"
            size="large"
            :loading="action === 'pay'"
            :disabled="busy || !paymentAllowed"
            @click="pay"
          >立即支付</el-button>
        </div>
      </div>
    </template>
    <EmptyState v-else-if="phase === 'empty'" description="暂无预约信息" />
  </div>
</template>

<style scoped>
/* 数字用等宽数字形，日期和金额不跳字；字族仍回落项目现有的中文栈 */
.detail {
  --font-num: 'Bahnschrift', 'DIN Alternate', 'Inter', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  padding-top: 20px;
}

.hero { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; }
.date { display: flex; align-items: flex-end; gap: 8px; min-width: 0; }
.yr {
  align-self: flex-start; padding-top: 4px;
  font-size: 12.5px; color: var(--color-muted); letter-spacing: 0.06em;
}
.date b {
  font-family: var(--font-num);
  font-size: 64px; line-height: 0.82; font-weight: 700;
  letter-spacing: -0.03em; font-variant-numeric: tabular-nums;
}
.wd { padding-bottom: 3px; font-size: 14px; color: var(--color-muted); }
.slot { text-align: right; line-height: 1.45; padding-bottom: 3px; }
.slot b { display: block; font-size: 16px; font-weight: 700; }
.slot span { font-size: 13px; color: var(--color-muted); font-variant-numeric: tabular-nums; }

.statusline {
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px;
  margin-top: 18px; padding-bottom: 14px;
  border-bottom: 1px solid var(--color-hairline);
}
.statusline .sub { font-size: 13px; color: var(--color-muted); }
.queue { margin-left: auto; font-size: 13px; color: var(--color-muted); white-space: nowrap; }
.queue b {
  margin-left: 4px;
  font-family: var(--font-num); font-size: 20px; font-weight: 600; color: var(--color-ink);
  font-variant-numeric: tabular-nums;
}

/* 行程轴：四段等分，圆点居中，连线只在节点之间 */
.rail {
  display: grid; grid-template-columns: repeat(var(--steps, 4), 1fr);
  margin: 18px 0 0; padding: 0; list-style: none;
}
.rail li {
  position: relative; padding-top: 24px;
  text-align: center; font-size: 12px; line-height: 1.4; color: var(--color-muted);
}
.rail li::before {
  content: ''; position: absolute; top: 4px; left: 50%; width: 100%; height: 1px;
  background: var(--color-hairline);
}
.rail li:last-child::before { display: none; }
.rail li::after {
  content: ''; position: absolute; top: 0; left: calc(50% - 5px);
  width: 10px; height: 10px; border-radius: 50%; box-sizing: border-box;
  background: var(--color-canvas); border: 1px solid var(--color-border-strong);
  transition: background-color .2s var(--ease), border-color .2s var(--ease), box-shadow .2s var(--ease);
}
.rail li.done { color: var(--color-ink); }
.rail li.done::before { background: var(--color-ink); }
.rail li.done::after { background: var(--color-ink); border-color: var(--color-ink); }
.rail li.now { font-weight: 600; color: var(--now-color, var(--color-warning)); }
.rail li.now::after {
  background: var(--now-color, var(--color-warning));
  border-color: var(--now-color, var(--color-warning));
  box-shadow: 0 0 0 4px var(--now-halo, var(--color-warning-soft));
}
/* 终态是这张单子的结论，比中间步骤更重，不能用更淡的灰 */
.rail li.stop { font-weight: 700; color: var(--color-ink); }
.rail li.stop::after { background: var(--color-ink); border-color: var(--color-ink); }
.rail li.bad { font-weight: 600; color: var(--color-danger-text); }
.rail li.bad::after { background: var(--color-danger-text); border-color: var(--color-danger-text); }
.rail.t-warning { --now-color: var(--color-warning); --now-halo: var(--color-warning-soft); }
.rail.t-ongoing { --now-color: var(--color-ongoing); --now-halo: var(--color-ongoing-soft); }
.rail.t-success { --now-color: var(--color-success); --now-halo: var(--color-success-soft); }

/* 状态说明：底色只承担语义，文字都用同色系深色 */
.receipt { margin-top: 16px; color: var(--color-success); font-weight: 600; }
.notice {
  margin: 16px 0 0; padding: 12px 14px;
  border-radius: var(--radius-sm);
  font-size: 14px; line-height: 1.6; overflow-wrap: anywhere;
}
.notice b { display: block; font-size: 14px; font-weight: 600; }
.notice b + span { display: block; margin-top: 3px; }
.notice.t-warning { background: var(--color-warning-soft); color: var(--color-warning); }
.notice.t-danger { background: var(--color-danger-soft); color: var(--color-danger-text); }
.notice.t-terminated { background: var(--color-terminated-soft); color: var(--color-terminated); }
.notice.t-quiet { background: var(--color-surface-soft); color: var(--color-body); }
.notice .cd {
  font-family: var(--font-num); font-weight: 600; font-variant-numeric: tabular-nums;
}
.notice-link {
  appearance: none; border: 0; background: none; padding: 6px 0; margin-left: 4px;
  font-family: inherit; font-size: 14px; font-weight: 500; color: var(--color-ink);
  text-decoration: underline; text-underline-offset: 3px; cursor: pointer;
}

.sec {
  display: flex; align-items: baseline; justify-content: space-between; gap: 12px;
  margin: 34px 0 0; padding-top: 12px;
  border-top: 1px solid var(--color-ink);
  font-size: 15px; font-weight: 700; letter-spacing: 0.03em;
}
.sec em {
  font-style: normal; font-size: 12.5px; font-weight: 400;
  color: var(--color-muted); letter-spacing: 0;
}

/* 终态/超时：结论占首屏主角位，日期退成一行说明 */
.hero-verdict { display: block; }
.verdict { display: flex; flex-direction: column; gap: 6px; }
.verdict b {
  font-size: 40px; line-height: 1.1; font-weight: 700; letter-spacing: -0.01em;
}
.verdict span { font-size: 14px; color: var(--color-muted); }
.verdict.t-danger b { color: var(--color-danger-text); }
.verdict.t-terminated b { color: var(--color-ink); }
.hero-verdict .when {
  display: flex; align-items: baseline; justify-content: space-between; gap: 12px;
  margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--color-hairline);
}
.hero-verdict .when b { font-size: 15px; font-weight: 600; }
.hero-verdict .when span { font-size: 13px; color: var(--color-muted); font-variant-numeric: tabular-nums; }

.facts { display: grid; gap: 0; margin: 2px 0 0; }
.facts .row {
  display: grid; grid-template-columns: 56px minmax(0, 1fr); gap: 10px;
  padding: 13px 0; border-bottom: 1px solid var(--color-hairline-soft);
}
.facts dt { padding-top: 2px; font-size: 12.5px; color: var(--color-muted); }
.facts dd { margin: 0; min-width: 0; font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.facts .doc { display: flex; align-items: center; gap: 10px; }
.doc .n { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.doc .n b { font-size: 15px; font-weight: 600; }
.doc .n em { font-style: normal; font-size: 12.5px; font-weight: 400; color: var(--color-muted); }
.doc .go {
  margin-left: auto; flex: none;
  appearance: none; border: 0; background: none; padding: 6px 0; cursor: pointer;
  font-family: inherit; font-size: 13px; font-weight: 500; color: var(--color-ink);
  text-decoration: underline; text-underline-offset: 3px;
}
.facts .pet { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; }
.facts .pet em { font-style: normal; font-size: 12.5px; font-weight: 400; color: var(--color-muted); }
.facts .tnum { font-variant-numeric: tabular-nums; }
.facts .mono {
  font-size: 12.5px; font-weight: 500; color: var(--color-muted);
  letter-spacing: 0.02em; overflow-wrap: anywhere;
}

.sym {
  margin: 14px 0 0;
  font-size: 15px; line-height: 1.8; color: var(--color-body);
  white-space: pre-wrap; overflow-wrap: anywhere;
}
.sym.empty { color: var(--color-muted); }
.pics { margin-top: 14px; }

.rec-row {
  display: flex; justify-content: space-between; gap: 16px;
  padding: 13px 0; border-bottom: 1px solid var(--color-hairline-soft);
  font-size: 15px;
}
.rec-row span { flex: none; padding-top: 2px; font-size: 12.5px; color: var(--color-muted); }
.rec-row b { min-width: 0; text-align: right; overflow-wrap: anywhere; }
.rec-link {
  display: inline-block;
  appearance: none; border: 0; background: none; padding: 12px 0; cursor: pointer;
  font-family: inherit; font-size: 14px; font-weight: 500; color: var(--color-ink);
  text-decoration: underline; text-underline-offset: 3px;
}

.fee {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
  padding: 14px 0 4px; border-bottom: 1px solid var(--color-hairline-soft);
}
.fee > span { padding-top: 7px; font-size: 13px; color: var(--color-muted); }
.fee .amt { min-width: 0; text-align: right; }
.fee .amt b {
  display: block;
  font-family: var(--font-num); font-size: 26px; font-weight: 600;
  letter-spacing: 0.01em; font-variant-numeric: tabular-nums;
}
.fee .amt em { display: block; margin-top: 3px; font-style: normal; font-size: 12.5px; font-weight: 500; }
.fee .amt .muted { color: var(--color-muted); }

.ops { display: flex; flex-wrap: wrap; gap: 10px; margin: 28px 0 8px; }
.ops .el-button + .el-button { margin-left: 0; }
.ops .op-main { flex: 1 1 100%; }
.ops .el-button:not(.op-main) { flex: 1 1 140px; }

/* 位置、宽度上限与白底投影走公共 .pc-cta-bar；这里留高度与内部排布。 */
.pay-bar {
  min-height: var(--cta-bar-height);
  display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 16px;
}
.sum { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.sum > span { font-size: 12px; color: var(--color-muted); }
.sum b {
  font-family: var(--font-num); font-size: 22px; font-weight: 600;
  font-variant-numeric: tabular-nums; overflow-wrap: anywhere;
}
.sum .cd { color: var(--color-warning); font-variant-numeric: tabular-nums; }
.sum .cd.over { color: var(--color-danger-text); }
.pay-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.pay-actions .el-button + .el-button { margin-left: 0; }

@media (min-width: 600px) {
  /* 宽屏保持单列记录表：字段值仍然右对齐，标签与值横跨整行，不会被拆成半截分隔线 */
  .facts .row { grid-template-columns: 96px minmax(0, 1fr); }
  /* 医生主页是这位医生的入口，宽屏上跟着姓名走，不推到整行最右端 */
  .doc .go { margin-left: 4px; }
}
@media (max-width: 359px) {
  .date b { font-size: 52px; }
  .facts .row { grid-template-columns: 52px minmax(0, 1fr); gap: 8px; }
  .sum b { font-size: 20px; }
}
@media (prefers-reduced-motion: no-preference) {
  .pay-bar { animation: payment-enter .2s var(--ease); }
  .pay-actions .el-button--primary { transition: transform .15s var(--ease), background-color .15s var(--ease); }
  .pay-actions .el-button--primary:active { transform: scale(.98); }
}
@keyframes payment-enter { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
.sk-order { display: flex; flex-direction: column; gap: 18px; min-height: 560px; }
.sk-order-hero { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; }
.sk-order-date { width: 160px; height: 54px; border-radius: var(--radius-sm); }
.sk-order-slot { width: 96px; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
.sk-order-status { display: flex; align-items: center; gap: 12px; padding-bottom: 14px; border-bottom: 1px solid var(--color-hairline); }
.sk-order-chip { width: 72px; }
.sk-rail { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.sk-rail-step { display: flex; flex-direction: column; align-items: center; gap: 10px; }
.sk-rail-dot { width: 12px; height: 12px; }
.sk-order-notice { height: 64px; border-radius: var(--radius-sm); }
.sk-order-sec { display: flex; flex-direction: column; gap: 12px; padding-top: 12px; border-top: 1px solid var(--color-hairline); }
.sk-order-fact { display: grid; grid-template-columns: 64px minmax(0, 1fr); gap: 12px; align-items: center; padding: 6px 0; }
.notice-link, .doc .go { min-height: 44px; }
</style>
