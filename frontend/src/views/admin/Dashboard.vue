<script lang="ts">
type EChartsModule = typeof import('echarts/core')

let echartsPromise: Promise<EChartsModule> | null = null

function loadEcharts(): Promise<EChartsModule> {
  if (!echartsPromise) {
    echartsPromise = Promise.all([
      import('echarts/core'),
      import('echarts/charts'),
      import('echarts/components'),
      import('echarts/renderers')
    ]).then(([
      echarts,
      { BarChart, LineChart, PieChart },
      { GridComponent, LegendComponent, TooltipComponent },
      { CanvasRenderer }
    ]) => {
      echarts.use([BarChart, LineChart, PieChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])
      return echarts
    }).catch((err: unknown) => {
      echartsPromise = null
      throw err
    })
  }
  return echartsPromise
}
</script>

<script setup lang="ts">
import ClinicOperations from './ClinicOperations.vue'
import ClinicServices from '@/components/ClinicServices.vue'
import EmptyState from '@/components/EmptyState.vue'
import type { EChartsCoreOption, EChartsType } from 'echarts/core'
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { DashboardVo, Schema } from '@/api/types'
import type { AppointmentVo } from '@/api/types'
import { appointmentPage, dashboard } from '@/api/admin'
import LoadFailure from '@/components/LoadFailure.vue'
import { useAdminStore } from '@/stores/admin'
import { APPT_STATUS, tagType, text } from '@/utils/dict'
import { money, today } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'

const store = useAdminStore()
const days = ref(14)
const vo = ref<DashboardVo | null>(null)
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({
  loading: loader.loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: vo.value !== null
}))
const chartsLoading = ref(false)
const chartFailed = ref(false)
const unreadCount = ref<number | null>(null)
const unreadLoading = ref(false)
const unreadFailed = ref(false)
let chartRunId = 0
let unreadRequestId = 0
let echartsLib: EChartsModule | null = null

const elTrend = ref<HTMLElement | null>(null)
const elStatus = ref<HTMLElement | null>(null)
const elDept = ref<HTMLElement | null>(null)
const elTop = ref<HTMLElement | null>(null)
const charts: EChartsType[] = []
const chartResize = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    if (target.clientWidth && target.clientHeight) echartsLib?.getInstanceByDom(target as HTMLElement)?.resize()
  }
})

function disposeCharts(): void {
  chartResize.disconnect()
  charts.forEach((c) => c.dispose())
  charts.length = 0
}

function mount(echarts: EChartsModule, el: HTMLElement | null, option: EChartsCoreOption): void {
  // 原因: 空数据时图表容器隐藏，待节点可见且宽高非零后再创建画布
  if (!el?.isConnected || !el.clientWidth || !el.clientHeight) return
  const c = echarts.getInstanceByDom(el) || echarts.init(el)
  c.setOption(option, true)
  c.resize()
  if (!charts.includes(c)) {
    charts.push(c)
    chartResize.observe(el)
  }
}

// 原因: 图表渲染在 canvas 上无法读取 CSS 变量，且语义色板需避开仅表动作的品牌红
const ONGOING = '#1d63c8'
const SUCCESS = '#1f7a4d'
const WARNING = '#b3541e'
const TONE_COLOR: Record<string, string> = { ongoing: ONGOING, success: SUCCESS, warning: WARNING, danger: '#c13515', terminated: '#6a6a6a' }
const NEUTRAL = '#929292'

function buildTrendOption(trend: readonly Schema<'DailyTrendItemVo'>[]): EChartsCoreOption {
  return {
    tooltip: { trigger: 'axis' },
    legend: { data: ['预约量', '营收'], left: 'center', top: 0 },
    grid: { left: 42, right: 60, top: 58, bottom: 26 },
    xAxis: { type: 'category', data: trend.map((x) => String(x.day).slice(5)), boundaryGap: true },
    yAxis: [
      { type: 'value', name: '预约量', minInterval: 1, splitLine: { lineStyle: { type: 'dashed' } } },
      { type: 'value', name: '营收（元）', axisLabel: { formatter: '{value}' }, splitLine: { show: false } }
    ],
    series: [
      { name: '预约量', type: 'bar', data: trend.map((x) => x.cnt), barMaxWidth: 22, itemStyle: { color: ONGOING, borderRadius: [4, 4, 0, 0] } },
      { name: '营收', type: 'line', yAxisIndex: 1, smooth: true, symbolSize: 5, data: trend.map((x) => Number(x.income || 0)), itemStyle: { color: SUCCESS } }
    ]
  }
}

function buildStatusOption(statusDist: readonly Schema<'StatusCountVo'>[]): EChartsCoreOption {
  return {
    tooltip: { trigger: 'item' },
    legend: { bottom: 0, type: 'scroll' },
    series: [{
      type: 'pie', radius: ['46%', '68%'], center: ['50%', '44%'], avoidLabelOverlap: true,
      label: { formatter: '{b}\n{c}' },
      // 原因: statusDist 按 GROUP BY 返回，缺失状态不会占位，须按字典 tag 映射颜色防错位
      data: statusDist.map((x) => ({
        name: text(APPT_STATUS, x.status),
        value: x.cnt,
        itemStyle: { color: TONE_COLOR[tagType(APPT_STATUS, x.status)] || NEUTRAL }
      }))
    }]
  }
}

function buildRankOption(items: readonly Schema<'NamedCountVo'>[], color: string): EChartsCoreOption {
  return {
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    grid: { left: 76, right: 24, top: 16, bottom: 24 },
    xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { type: 'dashed' } } },
    yAxis: { type: 'category', data: items.map((x) => x.name).reverse() },
    series: [{ type: 'bar', data: items.map((x) => x.cnt).reverse(), barMaxWidth: 16, itemStyle: { color, borderRadius: [0, 4, 4, 0] } }]
  }
}

async function draw(v: DashboardVo, current: number): Promise<void> {
  chartFailed.value = false
  chartsLoading.value = !echartsLib
  try {
    const echarts = await loadEcharts()
    if (current !== chartRunId) return
    echartsLib = echarts
    mount(echarts, elTrend.value, buildTrendOption(v.trend || []))
    mount(echarts, elStatus.value, buildStatusOption(v.statusDist || []))
    mount(echarts, elDept.value, buildRankOption(v.deptDist || [], ONGOING))
    mount(echarts, elTop.value, buildRankOption(v.topDoctors || [], WARNING))
  } catch {
    if (current === chartRunId) chartFailed.value = true
  } finally {
    if (current === chartRunId) chartsLoading.value = false
  }
}

function retryCharts(): void {
  if (!vo.value) return
  const current = ++chartRunId
  chartFailed.value = false
  chartsLoading.value = true
  void draw(vo.value, current)
}

async function load(): Promise<void> {
  const result = await loader.run(() => dashboard(days.value))
  if (result === undefined) return
  const current = ++chartRunId
  vo.value = result
  if (!echartsLib) chartsLoading.value = true
  // 原因: 图表容器位于 v-else-if="vo" 内部，须等一帧 DOM 挂载后 ref 才非空
  await nextTick()
  if (current !== chartRunId || !vo.value) {
    if (current === chartRunId) chartsLoading.value = false
    return
  }
  await draw(vo.value, current)
}

async function loadUnread(): Promise<void> {
  const current = ++unreadRequestId
  unreadLoading.value = true
  unreadFailed.value = false
  try {
    const count = await store.refreshUnread()
    if (current === unreadRequestId) unreadCount.value = count
  } catch {
    if (current === unreadRequestId) {
      unreadCount.value = null
      unreadFailed.value = true
    }
  } finally {
    if (current === unreadRequestId) unreadLoading.value = false
  }
}

const queue = ref<AppointmentVo[]>([])
const queueFailed = ref(false)
async function loadQueue() {
  if (document.hidden || !store.isDoctor) return
  try {
    queue.value = (await appointmentPage({
      pageNum: 1, pageSize: 5, status: 0, payStatus: 1, start: today(), end: today()
    })).records
    queueFailed.value = false
  } catch {
    queueFailed.value = true
  }
}
const refreshQueue = () => { void loadQueue() }
let timer: ReturnType<typeof setInterval>
onMounted(() => {
  if (store.isDoctor) {
    refreshQueue()
    timer = setInterval(refreshQueue, 30000)
    document.addEventListener('visibilitychange', refreshQueue)
  }
  void load()
  if (store.isDoctor) void loadUnread()
})
onBeforeUnmount(() => {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', refreshQueue)
  chartRunId++
  unreadRequestId++
  loader.reset()
  disposeCharts()
})
</script>

<template>
  <div class="page" :aria-busy="loader.loading.value || chartsLoading">
    <div class="bar"><h2>{{ store.isDoctor ? '今日接诊' : '今日概览' }}</h2><ClinicServices v-if="store.isAdmin" /><span class="pc-muted">{{ today() }}</span></div>
    <LoadFailure v-if="phase === 'failed'" @retry="load" />
    <template v-else>
      <template v-if="phase === 'initial'">
        <div class="kpis" aria-hidden="true">
          <div v-for="i in 3" :key="i" class="kpi sk-kpi">
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-35" />
            <el-skeleton-item class="sk sk-kpi-num" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-65" />
          </div>
        </div>
        <section class="pc-card pending sk-pending" aria-hidden="true">
          <el-skeleton-item class="sk sk-line sk-w-25" />
          <el-skeleton-item class="sk sk-line sk-w-35" />
        </section>
        <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-35" aria-hidden="true" />
      </template>
      <template v-else-if="vo">
        <div v-if="store.isDoctor" class="kpis doctor-tasks" :class="{ 'pc-refreshing': phase === 'refreshing' }">
          <router-link class="kpi" :to="{ path: '/admin/appointments', query: { day: today(), status: 0 } }">
            <span class="lb">今日待接诊</span><b>{{ vo.todayPending }}</b>
            <i class="pc-muted">含待支付预约 · 查看预约 →</i>
          </router-link>
          <router-link class="kpi" :to="{ path: '/admin/appointments', query: { day: today(), status: 1 } }">
            <span class="lb">今日接诊中</span><b>{{ vo.todayAccepted }}</b>
            <i class="pc-muted">继续接诊 →</i>
          </router-link>
          <div class="kpi">
            <span class="lb">未读问诊</span>
            <b :class="{ unknown: unreadLoading || unreadFailed }" aria-live="polite">
              {{ unreadLoading ? '正在获取…' : unreadFailed ? '暂未获取' : unreadCount }}
            </b>
            <i v-if="!unreadLoading && !unreadFailed" class="pc-muted">{{ unreadCount ? '个问诊有新消息' : '暂无新消息' }}</i>
            <div class="task-actions">
              <router-link to="/admin/consult" custom v-slot="{ href, navigate }">
                <el-button tag="a" :href="href" link type="primary" @click="navigate">查看问诊 →</el-button>
              </router-link>
              <el-button v-if="unreadFailed" link @click="loadUnread">重试</el-button>
            </div>
          </div>
        </div>
        <div v-else class="kpis" :class="{ 'pc-refreshing': phase === 'refreshing' }">
          <router-link class="kpi" :to="{ path: '/admin/appointments', query: { day: today() } }">
            <span class="lb">今日预约</span><b>{{ vo.todayOrders }}</b>
            <i class="pc-muted">{{ text(APPT_STATUS, 0) }} {{ vo.todayPending }}   {{ text(APPT_STATUS, 1) }} {{ vo.todayAccepted }}   {{ text(APPT_STATUS, 2) }} {{ vo.todayFinished }}</i>
          </router-link>
          <div class="kpi">
            <span class="lb">今日营收</span><b class="money">{{ money(vo.todayIncome) }}</b>
            <i class="pc-muted">按就诊日统计已支付订单</i>
          </div>
          <div class="kpi">
            <span class="lb">医生在线</span><b>{{ vo.onlineDoctors }} / {{ vo.totalDoctors }}</b>
          </div>
        </div>

        <section v-if="store.isAdmin && vo.settlement" class="pc-card settlement">
          <strong>今日就诊订单</strong>
          <span>收款 {{ money(vo.settlement.received) }}</span>
          <span>已退款 {{ money(vo.settlement.refunded) }}</span>
          <span>退款中 {{ money(vo.settlement.refunding) }}</span>
          <span>净收款 {{ money(vo.settlement.net) }}</span>
          <span>宠主取消 {{ vo.settlement.patientCancelled }}</span>
          <span>院方取消 {{ vo.settlement.clinicCancelled }}</span>
          <span>超时 {{ vo.settlement.timedOut }}</span>
        </section>
        <ClinicOperations v-if="store.isAdmin" />
        <section v-if="store.isDoctor" class="pc-card queue">
          <h2>今日候诊</h2>
          <router-link to="/admin/consult">问诊待接诊 {{ store.pending }} · 有未读消息 {{ store.unread }}</router-link>
          <el-button v-if="queueFailed" link @click="loadQueue">刷新候诊失败，重试</el-button>
          <p v-else-if="!queue.length">暂无已支付候诊预约</p>
          <router-link v-for="visit in queue" :key="visit.id" :to="'/admin/workbench/' + visit.id">
            {{ visit.startTime?.slice(0, 5) }} · {{ visit.queueNo }} 号 · {{ visit.petName }} · 查看接诊资料 →
          </router-link>
        </section>
        <section class="pc-card pending"  :class="{ 'pc-refreshing': phase === 'refreshing' }">
          <h2>待关注事项</h2>
          <div class="pending-item">
            <span>待回复评价</span><b>{{ vo.reviewPendingReply }}</b>
            <router-link to="/admin/reviews?status=1&amp;replied=false" custom v-slot="{ href, navigate }">
              <el-button tag="a" :href="href" @click="navigate">查看评价</el-button>
            </router-link>
          </div>
          <div class="pending-item">
            <span>待支付预约</span><b>{{ vo.unpaidTimeoutRisk }}</b>
            <router-link :to="{ path: '/admin/appointments', query: { status: 0, payStatus: 0 } }" custom v-slot="{ href, navigate }">
              <el-button tag="a" :href="href" @click="navigate">查看预约</el-button>
            </router-link>
          </div>
        </section>
        <p class="archive-summary pc-muted" :class="{ 'pc-refreshing': phase === 'refreshing' }">{{ store.isDoctor ? '已服务宠物主人' : '宠物主人' }} {{ vo.totalUsers }} 位 · 宠物档案 {{ vo.totalPets }} 份</p>
      </template>

      <div class="bar"><h2>业务统计</h2><el-radio-group v-model="days" size="small" @change="load"><el-radio-button :value="7">近 7 天</el-radio-button><el-radio-button :value="14">近 14 天</el-radio-button><el-radio-button :value="30">近 30 天</el-radio-button></el-radio-group></div>

      <template v-if="phase === 'initial'">
        <div v-if="store.isDoctor" class="doctor-summary pc-card" aria-hidden="true">
          <el-skeleton-item variant="caption" v-for="i in 4" :key="i" class="sk sk-line-sm sk-doc-item" />
        </div>
        <div class="grid" aria-hidden="true">
          <section v-for="i in 4" :key="i" class="pc-card chart">
            <el-skeleton-item class="sk sk-line sk-w-35 sk-chart-title" />
            <el-skeleton-item class="sk sk-cv" />
          </section>
        </div>
      </template>
      <template v-else-if="vo">
        <div v-if="store.isDoctor" class="doctor-summary pc-card" :class="{ 'pc-refreshing': phase === 'refreshing' }">
          <router-link :to="{ path: '/admin/appointments', query: { day: today() } }" custom v-slot="{ href, navigate }">
            <el-button tag="a" :href="href" link @click="navigate">今日预约 {{ vo.todayOrders }} 单 →</el-button>
          </router-link>
          <span>已完成 {{ vo.todayFinished }} 单</span>
          <span>今日营收 {{ money(vo.todayIncome) }}（按就诊日统计）</span>
          <span>医生在线 {{ vo.onlineDoctors }} / {{ vo.totalDoctors }}</span>
        </div>
        <div class="grid" :class="{ 'pc-refreshing': phase === 'refreshing' }">
          <section class="pc-card chart trend">
            <h3>预约量与营收趋势</h3>
            <div v-show="vo.trend?.length" class="cv-wrap">
              <div ref="elTrend" class="cv" />
              <div v-if="chartsLoading && !chartFailed" class="cv-overlay" aria-hidden="true"><el-skeleton-item class="sk sk-cv" /></div>
              <div v-else-if="chartFailed" class="cv-fallback" role="alert"><span class="pc-muted">图表加载失败</span><el-button size="small" @click="retryCharts">重试加载图表</el-button></div>
            </div>
            <EmptyState v-if="!vo.trend?.length" size="compact" description="该时段暂无统计数据" />
          </section>
          <section class="pc-card chart">
            <h3>预约状态分布</h3>
            <div v-show="vo.statusDist?.length" class="cv-wrap">
              <div ref="elStatus" class="cv" />
              <div v-if="chartsLoading && !chartFailed" class="cv-overlay" aria-hidden="true"><el-skeleton-item class="sk sk-cv" /></div>
              <div v-else-if="chartFailed" class="cv-fallback" role="alert"><span class="pc-muted">图表加载失败</span><el-button size="small" @click="retryCharts">重试加载图表</el-button></div>
            </div>
            <EmptyState v-if="!vo.statusDist?.length" size="compact" description="该时段暂无统计数据" />
          </section>
          <section class="pc-card chart">
            <h3>科室预约量</h3>
            <div v-show="vo.deptDist?.length" class="cv-wrap">
              <div ref="elDept" class="cv" />
              <div v-if="chartsLoading && !chartFailed" class="cv-overlay" aria-hidden="true"><el-skeleton-item class="sk sk-cv" /></div>
              <div v-else-if="chartFailed" class="cv-fallback" role="alert"><span class="pc-muted">图表加载失败</span><el-button size="small" @click="retryCharts">重试加载图表</el-button></div>
            </div>
            <EmptyState v-if="!vo.deptDist?.length" size="compact" description="该时段暂无统计数据" />
          </section>
          <section class="pc-card chart">
            <h3>医生接诊量排行</h3>
            <div v-show="vo.topDoctors?.length" class="cv-wrap">
              <div ref="elTop" class="cv" />
              <div v-if="chartsLoading && !chartFailed" class="cv-overlay" aria-hidden="true"><el-skeleton-item class="sk sk-cv" /></div>
              <div v-else-if="chartFailed" class="cv-fallback" role="alert"><span class="pc-muted">图表加载失败</span><el-button size="small" @click="retryCharts">重试加载图表</el-button></div>
            </div>
            <EmptyState v-if="!vo.topDoctors?.length" size="compact" description="该时段暂无统计数据" />
          </section>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.settlement { display: flex; flex-wrap: wrap; gap: 12px 20px; padding: 16px; }
.page { gap: 14px; }
.bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.kpi {
  background: var(--color-canvas); border: 1px solid var(--color-hairline); border-radius: var(--radius-md);
  padding: 22px; text-align: left; display: flex; flex-direction: column; gap: 10px;
  font-family: inherit; cursor: default;
}
a.kpi { cursor: pointer; }
a.kpi:hover { border-color: var(--color-primary); }
.kpi .lb { font-size: 13px; color: var(--color-muted); }
.kpi b { font-size: 30px; line-height: 1.2; color: var(--color-ink); font-variant-numeric: tabular-nums; }
/* 金额用 ink：warning 橙在别处表示"待处理"，借给营收会读成告警（design.md 色彩约定） */
.kpi .money { color: var(--color-ink); }
.kpi i { font-style: normal; font-size: 12px; }
.kpi .unknown { font-size: 18px; color: var(--color-muted); }
.doctor-tasks .kpi { min-width: 0; }
.task-actions { display: flex; align-items: center; gap: 12px; margin-top: auto; }
.task-actions .el-button + .el-button { margin-left: 0; }
.doctor-summary { display: flex; align-items: center; flex-wrap: wrap; gap: 12px 24px; font-size: 13px; color: var(--color-muted); }
.grid { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: 12px; }
.chart h3 { margin: 0 0 8px; font-size: 14px; }
.cv-wrap { position: relative; height: 260px; }
.cv { height: 260px; }
.cv-overlay { position: absolute; inset: 0; background: var(--color-canvas); display: flex; }
.sk-cv { width: 100%; height: 260px; border-radius: var(--radius-sm); }
.cv-fallback { position: absolute; inset: 0; background: var(--color-canvas); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; font-size: 13px; }
.sk-kpi { min-height: 126px; pointer-events: none; }
.sk-kpi-num { width: 42%; height: 34px; }
.sk-pending { min-height: 68px; pointer-events: none; }
.sk-doc-item { width: 120px; }
.sk-chart-title { margin-bottom: 10px; }
h2 { margin: 0; font-size: 16px; font-weight: 600; }
.pending { display: flex; align-items: center; flex-wrap: wrap; gap: 24px; }
.pending-item { display: flex; align-items: center; gap: 16px; font-size: 14px; }
.pending-item b { font-size: 24px; font-variant-numeric: tabular-nums; }
.chart { min-width: 0; }
.chart > .el-empty { min-height: 260px; }
@media (max-width: 900px) { .grid { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 650px) { .kpis { grid-template-columns: minmax(0, 1fr); } .pending-item { flex-wrap: wrap; } }
.archive-summary { margin: 0 0 4px; font-size: 13px; }
.queue { display: grid; gap: 12px; margin: 16px 0; }
.queue a { color: var(--color-action); font-size: 14px; }
</style>
