<script setup lang="ts">
import PaymentTicket from './components/PaymentTicket.vue'
import EmptyState from '@/components/EmptyState.vue'
import { loadWithSavedScroll } from '@/utils/listScroll'
import LoadFailure from '@/components/LoadFailure.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { ElMessageBox } from '@/utils/messageBox'
import type { AppointmentVo, Schema } from '@/api/types'
import { appointmentPage, cancelAppointment } from '@/api/user'
import { APPT_STATUS, CONSULT_TYPE, PAY_STATUS, PERIOD, tagType, text } from '@/utils/dict'
import { money, toDate, toDateTime, visitTimeRange } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import { deriveAppointmentViewState } from '@/domain/appointmentViewState'
import { canSubmitPayment, needPayment, remainingPaySeconds } from '@/domain/paymentDeadline'
import StatusChip from '@/components/StatusChip.vue'

type OrderTabKey = 'all' | 'pending' | 'accepted' | 'finished' | 'missed' | 'closed'

const router = useRouter()
const route = useRoute()
const rawTab = typeof route.query.tab === 'string' ? route.query.tab : ''
const tab = ref<OrderTabKey>(
  rawTab === 'pending' || rawTab === 'accepted' || rawTab === 'finished' || rawTab === 'closed' || rawTab === 'missed'
    ? rawTab
    : 'all'
)
const list = ref<AppointmentVo[]>([])
const total = ref(0)
const petId = ref(Number(route.query.petId) || undefined)
const pageNum = ref(Math.max(1, (typeof route.query.page === 'string' ? parseInt(route.query.page, 10) : 1) || 1))
const pageSize = 10
const loader = createViewLoader(true)
const phase = computed(() =>
  resolveViewPhase({
    loading: loader.loading.value,
    loadedOnce: loader.loadedOnce.value,
    failed: loader.failed.value,
    hasData: list.value.length > 0
  })
)
const cancelling = ref<number>()
const expanded = ref<number>()
const payOpen = ref(false)
const ticketOrder = ref<AppointmentVo | null>(null)
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | null = null
let expiryRefresh = 0

const TAB_STATUSES: ReadonlyArray<{ key: Exclude<OrderTabKey, 'all'>; status: Schema<'AppointmentStatus'> }> = [
  { key: 'pending', status: 0 },
  { key: 'accepted', status: 1 },
  { key: 'finished', status: 2 },
  { key: 'closed', status: 3 },
  { key: 'missed', status: 4 }
]
const tabs = computed<ReadonlyArray<{ key: OrderTabKey; label: string; status: Schema<'AppointmentStatus'> | null }>>(() => [
  { key: 'all', label: '全部', status: null },
  ...TAB_STATUSES.map((t) => ({ ...t, label: text(APPT_STATUS, t.status) }))
])

const left = (row: AppointmentVo): number => remainingPaySeconds(row, now.value)
const needPay = (row: AppointmentVo): boolean => needPayment(row)
const canPay = (row: AppointmentVo, nowMs: number): boolean => canSubmitPayment(row, nowMs)

async function load(): Promise<void> {
  const page = await loader.run(async () => {
    await router.replace({ query: { petId: petId.value, tab: tab.value === 'all' ? undefined : tab.value, page: pageNum.value > 1 ? pageNum.value : undefined } })
    const s = tabs.value.find((t) => t.key === tab.value)?.status
    return appointmentPage({ petId: petId.value, pageNum: pageNum.value, pageSize, status: s ?? undefined })
  })
  if (!page) return
  list.value = page.records
  total.value = page.total
}

function changeTab(): void {
  pageNum.value = 1
  void load()
}

function pay(row: AppointmentVo) {
  if (!canPay(row, now.value)) return
  ticketOrder.value = row
  payOpen.value = true
}

async function cancel(row: AppointmentVo): Promise<void> {
  const orderId = row.id
  if (!orderId || cancelling.value) return
  cancelling.value = orderId
  try {
    const tip = row.payStatus === 1 ? '取消后号源会退回，已支付的费用将原路退回。' : '取消后号源会退回，预约作废。'
    const result = await ElMessageBox.prompt(tip, '取消预约', {
    inputPlaceholder: '取消原因（选填）',
    inputValue: '',
    confirmButtonText: '确认取消',
    cancelButtonText: '再想想',
    inputValidator: (v: string) => ((v || '').length > 200 ? '取消原因不超过 200 字' : true)
  }).catch(() => null)
  if (!result) return
  await cancelAppointment(orderId, { reason: result.value || undefined })
    ElMessage.success('订单已取消')
    await load()
  } finally { cancelling.value = undefined }
}

onMounted(() => {
  void loadWithSavedScroll(load)
  timer = setInterval(() => {
    now.value = Date.now()
    if (!loader.loading.value && now.value - expiryRefresh >= 60000 && list.value.some((o) => needPay(o) && !canPay(o, now.value))) {
      expiryRefresh = now.value
      void load()
    }
  }, 1000)
})
onBeforeUnmount(() => {
  if (timer !== null) clearInterval(timer)
})
</script>

<template>
  <div class="wrap">
    <LoadFailure v-if="loader.refreshFailed.value" message="刷新失败，正在显示上次的结果" @retry="load" />
    <LoadFailure v-if="phase === 'failed'" @retry="load" />
    <h1 class="pc-title">我的预约</h1>
    <el-tabs v-model="tab" class="tabs" stretch @tab-change="changeTab">
      <el-tab-pane v-for="t in tabs" :key="t.key" :label="t.label" :name="t.key" />
    </el-tabs>

    <PaymentTicket v-model="payOpen" :order="ticketOrder" @closed="load" />
    <el-tag v-if="petId" closable @close="petId = undefined; pageNum = 1; load()">已按宠物筛选</el-tag>
    <div class="list" :class="{ 'pc-refreshing': phase === 'refreshing' }" :aria-busy="loader.loading.value">
      <template v-if="phase === 'initial'">
        <div v-for="i in 3" :key="`os-${i}`" class="pc-card sk-card" aria-hidden="true">
          <div class="sk-order-top">
            <el-skeleton-item class="sk sk-line sk-w-35" />
            <el-skeleton-item class="sk sk-pill sk-order-tag" />
          </div>
          <div class="sk-order-grid">
            <el-skeleton-item variant="caption" v-for="j in 4" :key="j" class="sk sk-line-sm sk-w-75" />
          </div>
          <el-skeleton-item class="sk sk-order-sym" />
          <div class="sk-order-top">
            <el-skeleton-item class="sk sk-line sk-w-25" />
            <el-skeleton-item class="sk sk-pill sk-order-act" />
          </div>
        </div>
      </template>
      <template v-else-if="phase !== 'failed'">
        <article v-for="o in list" :key="o.id" class="pc-card order" @click="router.push(`/order/${o.id}`)">
          <header>
            <router-link :to="`/order/${o.id}`" @click.stop><b>{{ o.doctorName }}</b></router-link>
            <span class="pc-muted">{{ o.departmentName }} {{ text(PERIOD, o.period) }}</span>
            <StatusChip class="st" :tone="deriveAppointmentViewState(o, now).statusTone">{{ deriveAppointmentViewState(o, now).statusText }}</StatusChip>
          </header>

          <div class="grid">
            <div><i>就诊时段</i>{{ toDate(o.appointmentDate) }} <span class="range">{{ visitTimeRange(o.startTime, o.endTime) }}</span></div>
            <div><i>就诊宠物</i>{{ o.petName }}（{{ o.petSpecies }}）</div>
            <div><i>问诊方式</i>{{ text(CONSULT_TYPE, o.consultType) }}</div>
            <div><i>排队号</i>{{ o.queueNo ? o.queueNo + ' 号' : '—' }}</div>
          </div>

          <p v-if="o.handoverPending" role="status">请联系前台确认就诊安排。</p>
          <p v-else-if="o.cancelBy === 'CLINIC'" role="status">{{ o.cancelReason }}。请在详情中改约。</p>
          <p v-else-if="o.status === 0 && o.checkedInAt">已到院报到，请等候接诊。</p>
          <p class="sym" :class="{ expanded: expanded === o.id }">{{ o.symptom }}</p>
          <el-button v-if="(o.symptom?.length || 0) > 42" link @click.stop="expanded = expanded === o.id ? undefined : o.id">{{ expanded === o.id ? '收起' : '展开症状' }}</el-button>

          <footer @click.stop>
            <div class="money">
              <b>{{ money(o.amount) }}</b>
              <span v-if="o.paymentState === 'VERIFYING'">支付核实中</span>
              <span v-else-if="o.refundStatus === 'PENDING'">原路退款中</span>
              <span v-else-if="o.refundStatus === 'MANUAL'">退款需人工核实</span>
              <span v-else-if="o.refundStatus === 'REFUNDED'">已原路退款</span>
              <StatusChip v-else :tone="tagType(PAY_STATUS, o.payStatus)">{{ text(PAY_STATUS, o.payStatus) }}</StatusChip>
              <span v-if="needPay(o) && left(o)" class="cd">剩 {{ Math.floor(left(o) / 60) }}:{{ String(left(o) % 60).padStart(2, '0') }} 关闭</span>
            </div>
            <div class="ops">
              <router-link :to="`/order/${o.id}`" custom v-slot="{ href, navigate }">
                <el-button tag="a" :href="href" size="small" @click="navigate">详情</el-button>
              </router-link>
              <template v-if="needPay(o)">
                <el-button size="small" :loading="cancelling === o.id" @click="cancel(o)">取消</el-button>
                <el-button size="small" type="primary" :disabled="!canPay(o, now)" @click="pay(o)">{{ canPay(o, now) ? '支付' : '支付已超时' }}</el-button>
              </template>
              <router-link v-if="o.recordId" :to="`/record/${o.recordId}`" custom v-slot="{ href, navigate }">
                <el-button tag="a" :href="href" size="small" @click="navigate">病历</el-button>
              </router-link>
              <router-link v-if="o.status === 2 && o.isReviewed !== 1" :to="`/review/${o.id}`" custom v-slot="{ href, navigate }">
                <el-button tag="a" :href="href" size="small" @click="navigate">评价</el-button>
              </router-link>
              <StatusChip v-if="o.isReviewed === 1" tone="plain">已评价</StatusChip>
            </div>
          </footer>
          <p class="pc-muted ct">下单于 {{ toDateTime(o.createTime) }}</p>
        </article>

        <EmptyState v-if="phase === 'empty'" description="还没有预约记录">
          <router-link to="/doctors" custom v-slot="{ href, navigate }">
            <el-button tag="a" :href="href" type="primary" @click="navigate">去找医生</el-button>
          </router-link>
        </EmptyState>
      </template>
    </div>

    <el-pagination v-if="total > pageSize" v-model:current-page="pageNum" :page-size="pageSize" :total="total"
                   layout="prev, pager, next" background small class="pager" @current-change="load" />
  </div>
</template>

<style scoped>
.tabs :deep(.el-tabs__nav-wrap) { padding: 0; }
.tabs :deep(.el-tabs__item) { padding: 0 4px; min-width: 0; font-size: var(--font-label); }
.list { display: grid; gap: 12px; min-height: 180px; }
.order { cursor: pointer; }
@media (hover: hover) and (pointer: fine) {
  .order:hover { border-color: var(--color-border-strong); }
}
header { display: flex; align-items: center; gap: 8px; }
header b { font-size: 16px; font-weight: 600; color: var(--color-ink); }
header .st { margin-left: auto; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 12px; margin: 12px 0; font-size: 13px; }
.grid i { font-style: normal; color: var(--color-muted); margin-right: 4px; }
.sym {
  margin: 0; font-size: var(--font-reading); color: var(--color-body); background: var(--color-surface-soft);
  border-radius: var(--radius-sm); padding: 8px 10px; line-height: var(--line-reading);
  white-space: pre-wrap; overflow-wrap: anywhere;
}
footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
.money { display: flex; align-items: center; gap: 8px; }
.money b { color: var(--color-ink); font-size: 16px; font-weight: 700; }
/* 倒计时是"待办"不是"错误"，用 warning 而不是危险色 */
.cd { font-size: var(--font-label); color: var(--color-warning); }
.ops { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ct { margin: 10px 0 0; font-size: var(--font-meta); }
.pager { justify-content: center; margin-top: 16px; }
header { flex-wrap: wrap; }
header b { overflow-wrap: anywhere; }
.grid { grid-template-columns: repeat(2, minmax(0, 1fr)); font-size: 14px; gap: 10px 16px; }
.grid > div { min-width: 0; overflow-wrap: anywhere; }
.grid .range { white-space: nowrap; }
.grid i { display: block; font-size: var(--font-label); margin-bottom: 3px; }
.money { flex-wrap: wrap; }
.ops { margin-left: auto; }
.ops .el-button { margin-left: 0; }
.ct { font-size: var(--font-meta); }
.sk-order-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.sk-order-tag { width: 64px; }
.sk-order-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; }
.sk-order-sym { height: 42px; border-radius: var(--radius-sm); }
.sk-order-act { width: 88px; }

.sym:not(.expanded) { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sym.expanded { white-space: pre-wrap; overflow-wrap: anywhere; max-height: none; display: block; }
</style>
