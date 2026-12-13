<script setup lang="ts">
import ClinicOperations from './ClinicOperations.vue'
import EmptyState from '@/components/EmptyState.vue'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { type LocationQueryRaw, type LocationQueryValue, useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import type { AppointmentVo, DoctorVo, Schema } from '@/api/types'
import { ElMessageBox } from '@/utils/messageBox'
import { accept, checkIn, appointmentPage, cancel, doctorPage, finish } from '@/api/admin'
import { useAdminStore } from '@/stores/admin'
import { APPT_STATUS, CONSULT_TYPE, PAY_STATUS, PERIOD, options, tagType, text } from '@/utils/dict'
import { addClinicDays, clinicDateToLocalDate, clinicToday, weekdayLabel } from '@/utils/clinicTime'
import { dayLabel, money, toDate, today } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import StatusChip from '@/components/StatusChip.vue'
import LoadFailure from '@/components/LoadFailure.vue'

type DoctorOption = DoctorVo & { id: number }

interface FilterState {
  pageNum: number
  pageSize: number
  status: number | null
  payStatus: number | null
  doctorId: number | null
}

type QueryVal = LocationQueryValue | LocationQueryValue[] | undefined
const queryStr = (v: QueryVal): string => (typeof v === 'string' ? v : '')
const numberParam = (v: QueryVal, fallback: number | null = null): number | null => {
  const raw = queryStr(v)
  return raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : fallback
}

const store = useAdminStore()
const route = useRoute()
const router = useRouter()
const rows = ref<AppointmentVo[]>([])
const total = ref(0)
const loader = createViewLoader(true)
const { loading } = loader
const phase = computed(() => resolveViewPhase({ loading: loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: rows.value.length > 0 }))
const doctors = ref<DoctorOption[]>([])
const keyword = ref('')
const defaultToday = store.isDoctor && !['day', 'start', 'end', 'status', 'payStatus', 'keyword', 'doctorId']
  .some(key => queryStr(route.query[key]).trim())
const initDay = queryStr(route.query.day)
const initStart = queryStr(route.query.start)
const initEnd = queryStr(route.query.end)
const range = ref<string[]>(
  initDay ? [initDay, initDay]
    : initStart && initEnd ? [initStart, initEnd]
      : defaultToday ? [today(), today()] : []
)
const actingId = ref<number | null>(null)
const shortcuts = [
  { text: '今天', value: (): [Date, Date] => { const d = clinicDateToLocalDate(clinicToday()); return [d, d] } },
  { text: '明天', value: (): [Date, Date] => { const d = clinicDateToLocalDate(addClinicDays(clinicToday(), 1)); return [d, d] } },
  { text: '未来 7 天', value: (): [Date, Date] => { const t = clinicToday(); return [clinicDateToLocalDate(t), clinicDateToLocalDate(addClinicDays(t, 6))] } }
]

const q = reactive<FilterState>({
  pageNum: Math.max(1, numberParam(route.query.page, 1) ?? 1),
  pageSize: 20,
  status: numberParam(route.query.status),
  payStatus: numberParam(route.query.payStatus),
  doctorId: numberParam(route.query.doctorId)
})

async function load(): Promise<void> {
  const page = await loader.run(() => appointmentPage({
    keyword: keyword.value.trim() || undefined,
    pageNum: Math.max(1, numberParam(route.query.page, 1) ?? 1),
    pageSize: q.pageSize,
    status: (numberParam(route.query.status) ?? undefined) as Schema<'AppointmentStatus'> | undefined,
    payStatus: (numberParam(route.query.payStatus) ?? undefined) as Schema<'PayStatus'> | undefined,
    doctorId: numberParam(route.query.doctorId) ?? undefined,
    start: queryStr(route.query.day) || queryStr(route.query.start) || undefined,
    end: queryStr(route.query.day) || queryStr(route.query.end) || undefined
  }))
  if (!page) return
  rows.value = page.records
  total.value = page.total
}

function applyQuery(query: LocationQueryRaw): void {
  const location = { path: '/admin/appointments', query }
  if (router.resolve(location).fullPath === route.fullPath) void load()
  else void router.push(location)
}
function navigate(page = 1): void {
  // 原因: 地址中保存已应用查询条件，翻页不提交表单草稿
  applyQuery({ ...route.query, page: String(page) })
}
function search(): void {
  const query: Record<string, string> = { page: '1' }
  if (q.status !== null) query.status = String(q.status)
  if (q.payStatus !== null) query.payStatus = String(q.payStatus)
  if (q.doctorId !== null) query.doctorId = String(q.doctorId)
  if (range.value?.[0] && range.value[1]) Object.assign(query, { start: range.value[0], end: range.value[1] })
  applyQuery(query)
}
function quickDate(offset: number, days = 1) {
  const day = addClinicDays(today(), offset)
  range.value = [day, addClinicDays(day, days - 1)]
  search()
}
function reset(): void {
  keyword.value = ''
  Object.assign(q, { status: null, payStatus: null, doctorId: null })
  // 原因: 医生默认视图为今日接诊清单，重置时回到今天而非全量日期
  range.value = store.isDoctor ? [today(), today()] : []
  search()
}
watch(() => route.query, (query, previous) => {
  if (route.path !== '/admin/appointments') return
  q.pageNum = Math.max(1, numberParam(query.page, 1) ?? 1)
  const filtersChanged = (['status', 'payStatus', 'doctorId', 'day', 'start', 'end'] as const)
    .some((key) => query[key] !== previous[key])
  if (filtersChanged) {
    q.status = numberParam(query.status)
    q.payStatus = numberParam(query.payStatus)
    q.doctorId = numberParam(query.doctorId)
    const d = queryStr(query.day)
    const s = queryStr(query.start)
    const e = queryStr(query.end)
    range.value = d ? [d, d] : s && e ? [s, e] : []
  }
  void load()
})
const detailLocation = (row: AppointmentVo) => ({ path: `/admin/appointment/${row.id}`, query: { returnTo: route.fullPath } })

const groups = computed(() => {
  const buckets = new Map<string, AppointmentVo[]>()
  for (const row of rows.value) {
    const key = toDate(row.appointmentDate)
    let list = buckets.get(key)
    if (!list) {
      list = []
      buckets.set(key, list)
    }
    list.push(row)
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({
      date,
      list: [...list].sort((a, b) => (a.startTime || '').localeCompare(b.startTime || '') || (a.queueNo || 0) - (b.queueNo || 0))
    }))
})
const weekday = (date: string): string => weekdayLabel(date, 'long')
const dayTag = (date: string): string => {
  const label = dayLabel(date)
  return label === '今天' || label === '明天' ? label : ''
}
const waiting = (row: AppointmentVo): boolean => row.status === 0 && row.payStatus === 1 && !row.handoverPending
const canAccept = (row: AppointmentVo): boolean => waiting(row) && !!row.checkedInAt
const canCheckIn = (row: AppointmentVo): boolean => waiting(row) && !row.checkedInAt
const isTodayOnly = (): boolean => route.query.day === today()
  || (route.query.start === today() && route.query.end === today())
const emptyText = computed(() => store.isDoctor && isTodayOnly()
  ? '今天没有符合条件的预约'
  : '没有符合条件的预约单')

function showWeek(): void {
  const t = clinicToday()
  range.value = [t, addClinicDays(t, 6)]
  search()
}

// 原因: 接诊与结束为一次性状态迁移，单行执行期间加锁防连点触发状态冲突报错
async function run(row: AppointmentVo, action: (id: number) => Promise<void>): Promise<void> {
  if (actingId.value || row.id == null) return
  actingId.value = row.id
  try {
    await action(row.id)
  } finally {
    actingId.value = null
  }
}

const doCheckIn = (row: AppointmentVo): Promise<void> => run(row, async (id) => {
  await checkIn(id)
  ElMessage.success('已报到')
  await load()
})

const doAccept = (row: AppointmentVo): Promise<void> => run(row, async (id) => {
  await accept(id)
  ElMessage.success('已开始接诊')
  await router.push({ path: '/admin/workbench/' + id, query: { returnTo: route.fullPath } })
})

async function doFinish(row: AppointmentVo): Promise<void> {
  const ok = await ElMessageBox.confirm('完成后该单可写病历、可由宠物主人评价，确定结束就诊？', '结束就诊', {
    type: 'warning', confirmButtonText: '确定完成', cancelButtonText: '取消'
  }).then(() => true).catch(() => false)
  if (!ok) return
  await run(row, async (id) => {
    await finish(id)
    ElMessage.success('本次就诊已完成')
    void load()
  })
}

async function doCancel(row: AppointmentVo): Promise<void> {
  const res = await ElMessageBox.prompt('已支付的预约取消后将发起原路退款，可在订单详情查看进度。', '取消预约单', {
    inputPlaceholder: '取消原因（选填）', confirmButtonText: '确认取消', cancelButtonText: '再想想'
  }).catch(() => null)
  if (!res) return
  await run(row, async (id) => {
    await cancel(id, { reason: res.value || undefined })
    ElMessage.success('预约单已取消')
    void load()
  })
}

onMounted(() => {
  if (store.isAdmin) {
    void doctorPage({ pageNum: 1, pageSize: 100 })
      .then((p) => { doctors.value = p.records.filter((d): d is DoctorOption => d.id != null) })
      .catch(() => {})
    void load()
    return
  }
  // 原因: 默认未带日期参数时补齐今日筛选并写入地址栏，便于刷新与分享保留条件
  if (defaultToday) {
    void router.replace({
      path: '/admin/appointments',
      query: { ...route.query, start: today(), end: today() }
    })
    return
  }
  void load()
})
</script>

<template>
  <div class="page">
    <ClinicOperations v-if="store.isAdmin" @changed="load" />
    <div class="pc-card filter">
      <el-input v-model="keyword" clearable placeholder="订单号、宠物或主人" class="w150" @clear="search" @keyup.enter="search" />
      <el-segmented v-if="store.isDoctor && (q.status ?? 0) <= 2" :model-value="q.status ?? -1" aria-label="接诊状态"
                    :options="[{label:'全部',value:-1},{label:'待接诊',value:0},{label:'就诊中',value:1},{label:'已完成',value:2}]"
                    @change="q.status = $event === -1 ? null : $event; search()" />
      <el-select v-else @change="search" v-model="q.status" placeholder="全部状态" clearable class="w130">
        <el-option v-for="o in options(APPT_STATUS)" :key="o.value" :label="o.label" :value="o.value" />
      </el-select>
      <el-select @change="search" v-model="q.payStatus" placeholder="全部支付" clearable class="w130">
        <el-option v-for="o in options(PAY_STATUS)" :key="o.value" :label="o.label" :value="o.value" />
      </el-select>
      <el-select v-if="store.isAdmin" @change="search" v-model="q.doctorId" placeholder="全部医生" clearable filterable class="w150">
        <el-option v-for="d in doctors" :key="d.id" :label="`${d.name}（${d.title}）`" :value="d.id" />
      </el-select>
      <el-button-group v-if="store.isDoctor">
        <el-button @click="quickDate(0)">今天</el-button>
        <el-button @click="quickDate(1)">明天</el-button>
        <el-button @click="quickDate(0, 7)">未来 7 天</el-button>
      </el-button-group>
      <el-date-picker @change="search" v-model="range"  type="daterange" value-format="YYYY-MM-DD" :shortcuts="shortcuts" start-placeholder="就诊开始日期"
                      end-placeholder="就诊结束日期" class="w240" />
      <div class="sp" />
      <el-button @click="reset">重置</el-button>
      <el-button type="primary" :loading="loading" @click="search">查询</el-button>
    </div>

    <LoadFailure v-if="loader.refreshFailed.value" message="刷新失败，正在显示上次的结果" @retry="load" />
    <LoadFailure v-if="phase === 'failed'" @retry="load" />

    <div v-else-if="store.isDoctor" class="pc-card appt-card" :aria-busy="loading">
      <div class="list-head">
        <h2>接诊清单</h2>
        <el-skeleton-item v-if="phase === 'initial'" class="sk sk-inline" aria-hidden="true" />
        <span v-else>共 {{ total }} 单<span v-if="total > q.pageSize"> · 本页 {{ rows.length }} 单</span></span>
      </div>
      <div v-if="phase === 'initial'" class="sk-stack" aria-hidden="true">
        <div v-for="i in 3" :key="i" class="pc-card sk-card">
          <div class="sk-row"><el-skeleton-item variant="h3" class="sk sk-line-lg sk-w-25" /><el-skeleton-item class="sk sk-line sk-w-45" /></div>
          <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-65" />
          <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-85" />
        </div>
      </div>
      <div v-else :class="{ 'pc-refreshing': phase === 'refreshing' }">
        <section v-for="g in groups" :key="g.date" class="day-group" :aria-label="`${toDate(g.date)}预约`">
          <header class="day-head">
            <time :datetime="g.date">{{ toDate(g.date) }}</time>
            <span class="week">{{ weekday(g.date) }}</span>
            <b v-if="dayTag(g.date)" class="today">{{ dayTag(g.date) }}</b>
            <span v-if="groups.length > 1" class="count">{{ total > q.pageSize ? '本页 ' : '' }}{{ g.list.length }} 单</span>
          </header>
          <article v-for="row in g.list" :key="row.id" class="appt-row">
            <div class="slot">
              <b>{{ row.startTime?.slice(0, 5) }}</b>
              <span>{{ text(PERIOD, row.period) }}<template v-if="row.queueNo"> · {{ row.queueNo }} 号</template></span>
            </div>
            <div class="body">
              <div class="headline">
                <b class="pet">{{ row.petName }}</b>
                <span class="pc-muted">{{ row.petSpecies }}<template v-if="row.petBreed"> · {{ row.petBreed }}</template></span>
                <StatusChip v-if="row.handoverPending" tone="warning">停诊待交接</StatusChip><StatusChip v-else :tone="tagType(APPT_STATUS, row.status)">{{ text(APPT_STATUS, row.status) }}</StatusChip>
                <!-- 原因: 已支付是默认态，仅在未支付或已退款时渲染胶囊以突出异常状态 -->
                <StatusChip v-if="row.refundStatus">{{ row.refundStatus === 'MANUAL' ? '退款待核实' : row.refundStatus === 'PENDING' ? '退款中' : '已退款' }}</StatusChip>
                <StatusChip v-else-if="row.payStatus !== 1" :tone="tagType(PAY_STATUS, row.payStatus)">{{ text(PAY_STATUS, row.payStatus) }}</StatusChip>
              </div>
              <div class="meta">
                <span v-if="row.serviceName">{{ row.serviceName }}</span>
                <span>主人 {{ row.userNickname || '—' }}</span>
                <span>{{ text(CONSULT_TYPE, row.consultType) }}</span>
                <span class="order" :title="`预约单号 ${row.orderNo}`">单号 {{ row.orderNo }}</span>
              </div>
              <p v-if="row.symptom" class="sym">{{ row.symptom }}</p>
            </div>
            <div class="ops">
              <el-button v-if="canCheckIn(row)" type="primary" class="act" :loading="actingId === row.id" @click="doCheckIn(row)">到院报到</el-button>
              <el-button v-if="canAccept(row)" type="primary" class="act" :loading="actingId === row.id" @click="doAccept(row)">接诊</el-button>
              <template v-else-if="row.status === 1">
                <router-link :to="`/admin/workbench/${row.id}`" custom v-slot="{ href, navigate }">
                  <el-button tag="a" :href="href" type="primary" class="act" @click="navigate">继续接诊</el-button>
                </router-link>
                <el-button class="act" :loading="actingId === row.id" @click="doFinish(row)">完成</el-button>
              </template>
              <router-link v-else-if="row.status === 2" :to="`/admin/workbench/${row.id}`" custom v-slot="{ href, navigate }">
                <el-button tag="a" :href="href" :type="row.recordId ? '' : 'primary'" class="act" @click="navigate">
                  {{ row.recordId ? '查看病历' : '写病历' }}
                </el-button>
              </router-link>
              <router-link :to="detailLocation(row as AppointmentVo)" custom v-slot="{ href, navigate }">
                <el-button tag="a" :href="href" link @click="navigate">详情</el-button>
              </router-link>
              <el-button v-if="row.status === 0 && !row.handoverPending" link type="danger" :disabled="actingId === row.id" @click="doCancel(row as AppointmentVo)">取消</el-button>
            </div>
          </article>
        </section>
        <EmptyState v-if="phase === 'empty'" :description="emptyText">
          <el-button v-if="isTodayOnly()" type="primary" @click="showWeek">查看未来 7 天</el-button>
          <el-button v-else @click="reset">回到今天</el-button>
        </EmptyState>
      </div>
      <el-pagination v-if="total > q.pageSize" v-model:current-page="q.pageNum" :page-size="q.pageSize"
                     :total="total" layout="total, prev, pager, next" background small class="pager"
                     @current-change="navigate" />
    </div>

    <div v-else class="pc-card pc-scroll-x" tabindex="0" role="region" aria-labelledby="admin-appointments-summary" :aria-busy="loading">
      <div id="admin-appointments-summary" class="admin-list-summary"><b>预约列表</b><el-skeleton-item v-if="phase === 'initial'" class="sk sk-inline" aria-hidden="true" /><span v-else>共 {{ total }} 条</span></div>
      <el-table :data="rows" row-key="id" :class="{ 'pc-refreshing': phase === 'refreshing' }">
        <template #empty>
          <div v-if="phase === 'initial'" class="sk-table" aria-hidden="true"><div v-for="i in 7" :key="i" class="sk-table-row"><el-skeleton-item v-for="c in 4" :key="c" class="sk sk-line" /></div></div>
          <span v-else-if="phase === 'empty'">没有符合条件的预约单</span>
        </template>
        <el-table-column label="宠物 / 预约单号" min-width="190">
          <template #default="{ row }"><div class="cell-stack"><b>{{ row.petName }} <span class="pc-muted">{{ row.petSpecies }}</span></b><router-link class="link" :to="detailLocation(row as AppointmentVo)">{{ row.orderNo }}</router-link></div></template>
        </el-table-column>
        <el-table-column label="宠物主人" min-width="130">
          <template #default="{ row }"><div class="cell-stack"><span>{{ row.userNickname }}</span><span class="pc-muted">{{ row.userPhone }}</span></div></template>
        </el-table-column>
        <el-table-column label="医生 / 科室" min-width="120">
          <template #default="{ row }"><div class="cell-stack"><span>{{ row.doctorName }}</span><span class="pc-muted">{{ row.departmentName }}</span><small>{{ row.serviceName }}</small></div></template>
        </el-table-column>
        <el-table-column label="就诊时间" min-width="168">
          <template #default="{ row }">
            <div class="cell-stack"><span>{{ toDate(row.appointmentDate) }}</span>
            <span class="pc-muted">{{ text(PERIOD, row.period) }} {{ row.startTime?.slice(0, 5) }}<span v-if="row.queueNo" class="queue"> · {{ row.queueNo }} 号</span></span></div>
          </template>
        </el-table-column>
        <el-table-column label="状态 / 支付" min-width="112">
          <template #default="{ row }"><div class="cell-stack"><StatusChip v-if="row.handoverPending" tone="warning">停诊待交接</StatusChip><StatusChip v-else :tone="tagType(APPT_STATUS, row.status)">{{ text(APPT_STATUS, row.status) }}</StatusChip><StatusChip v-if="row.payStatus === 0 && row.refundStatus">预约未生效</StatusChip><StatusChip v-else :tone="tagType(PAY_STATUS, row.payStatus)">{{ text(PAY_STATUS, row.payStatus) }}</StatusChip><small v-if="row.checkedInAt">已报到</small><small v-if="row.refundStatus === 'REFUNDED' && row.payStatus === 0">已退款</small><small v-else-if="row.refundStatus === 'MANUAL'">退款需人工核实</small><small v-else-if="row.refundStatus === 'PENDING'">退款中</small></div></template>
        </el-table-column>
        <el-table-column label="金额" width="96" align="right">
          <template #default="{ row }">{{ money(row.amount) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="192" fixed="right">
          <template #default="{ row }">
            <router-link :to="detailLocation(row as AppointmentVo)" custom v-slot="{ href, navigate }">
              <el-button tag="a" :href="href" link type="primary" size="small" @click="navigate">详情</el-button>
            </router-link>
            <el-button v-if="canCheckIn(row as AppointmentVo)" link type="primary" size="small" :disabled="actingId === row.id" @click="doCheckIn(row as AppointmentVo)">报到</el-button>
            <el-button v-if="row.status === 0 && !row.handoverPending" link type="danger" size="small" :disabled="actingId === row.id" @click="doCancel(row as AppointmentVo)">取消</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination v-if="total > q.pageSize" v-model:current-page="q.pageNum" :page-size="q.pageSize"
                     :total="total" layout="total, prev, pager, next" background small class="pager"
                     @current-change="navigate" />
    </div>
  </div>
</template>

<style scoped>
.sp { flex: 1; }
.w130 { width: 130px; }
.w150 { width: 150px; }
.w240 { width: 300px; flex: none; }
.cell-stack { display: flex; flex-direction: column; align-items: flex-start; gap: 5px; }
.cell-stack b { font-weight: 600; }
.cell-stack b span { font-weight: 400; }
.link { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px; color: var(--color-muted); overflow-wrap: anywhere; }
.queue { white-space: nowrap; }
:deep(.el-table__empty-text:has(.sk-table)) { width: 100%; padding: 0 12px; line-height: normal; }

/* —— 医生接诊清单 —— */
.appt-card { padding: 20px 24px; container-type: inline-size; container-name: appt-card; }
.list-head { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px 16px; margin-bottom: 8px; }
.list-head h2 { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.5; }
.list-head span { color: var(--color-muted); font-size: 13px; }
.day-group { border-top: 1px solid var(--color-hairline-soft); }
.day-head { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; padding: 16px 0 6px; }
.day-head time { font-size: 15px; font-weight: 600; line-height: 1.5; font-variant-numeric: tabular-nums; }
.day-head .week { color: var(--color-muted); font-size: 13px; }
.day-head .today {
  padding: 2px 8px; border-radius: var(--radius-xs);
  background: var(--color-surface-strong); color: var(--color-ink);
  font-size: 12px; font-weight: 500; line-height: 1.6;
}
.day-head .count { margin-left: auto; color: var(--color-muted); font-size: 13px; }
.appt-row {
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr) auto;
  align-items: start;
  gap: 8px 20px;
  padding: 16px 0;
}
.appt-row + .appt-row { border-top: 1px solid var(--color-hairline-soft); }
.slot { display: flex; flex-direction: column; gap: 2px; padding-top: 1px; }
.slot b { font-size: 18px; font-weight: 600; line-height: 1.4; font-variant-numeric: tabular-nums; letter-spacing: -.2px; }
.slot span { color: var(--color-muted); font-size: 13px; line-height: 1.5; white-space: nowrap; }
.body { min-width: 0; }
.headline { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; }
.headline .pet { font-size: 16px; font-weight: 600; line-height: 1.5; }
.headline .pc-muted { font-size: 13px; }
.meta { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 12px; margin-top: 3px; color: var(--color-muted); font-size: 13px; line-height: 1.6; }
.meta .order { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px; color: var(--color-muted); }
.sym {
  margin: 6px 0 0;
  font-size: 13px; line-height: 1.65; color: var(--color-body); overflow-wrap: anywhere;
}
.ops { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
.ops .el-button + .el-button { margin-left: 0; }
.ops .act { min-width: 84px; }
/* 文字链单独撑出可点区域：详情与取消相邻，取消还是不可逆动作 */
.ops .el-button.is-link { min-height: 32px; padding: 0 8px; }

/* 卡片实际宽度受后台侧栏影响，用容器查询而不是视口宽度决定行内排布 */
@container appt-card (max-width: 820px) {
  .appt-row { grid-template-columns: 80px minmax(0, 1fr); }
  .ops { grid-column: 1 / -1; justify-content: flex-start; padding-left: 100px; }
}
@container appt-card (max-width: 600px) {
  .appt-row { grid-template-columns: minmax(0, 1fr); gap: 6px; padding: 14px 0; }
  .slot { flex-direction: row; align-items: baseline; gap: 8px; }
  .slot b { font-size: 17px; }
  .ops { grid-column: auto; justify-content: flex-start; padding-left: 0; margin-top: 4px; gap: 6px; }
  .ops .act { flex: none; min-width: 0; padding-inline: 8px; }
  .ops .el-button.is-link { min-height: 40px; padding: 0 10px; }
  .day-head .count { margin-left: 0; }
}
@media (max-width: 700px) {
  .appt-card { padding: 16px; }
}
@media (max-width: 800px) {
  .filter > .el-select { flex: 1 1 100%; width: 100%; min-width: 0; }
  /* admin.css 给日期范围设了 flex-grow: 0，这里用深度选择器把窄屏整行布局压回去 */
  .filter > :deep(.el-date-editor) { flex: 1 1 100%; width: 100%; min-width: 0; }
  .filter > .el-button { flex: 1; margin-left: 0; }
}
</style>
