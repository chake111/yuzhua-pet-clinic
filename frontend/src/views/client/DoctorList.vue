<script setup lang="ts">
import EmptyState from '@/components/EmptyState.vue'
import { loadWithSavedScroll } from '@/utils/listScroll'
import LoadFailure from '@/components/LoadFailure.vue'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import ClinicPicker from '@/components/ClinicPicker.vue'
import { clinicId, clinicOrder, listServices, mode, type ServiceItem } from '@/composables/nearby'
import { addClinicDays, clinicToday } from '@/utils/clinicTime'
import { useRoute, useRouter } from 'vue-router'
import { Check, Close, Filter, Search } from '@element-plus/icons-vue'
import { dayLabel } from '@/utils/format'
import type { DepartmentVo, DoctorVo } from '@/api/types'
import { departments, doctors } from '@/api/user'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import DoctorCard from '@/components/DoctorCard.vue'
import DoctorCardSkeleton from '@/components/DoctorCardSkeleton.vue'

interface DoctorFilterState {
  keyword: string
  departmentId: number | null
  onlineOnly: boolean
  hasSlots: boolean
  sort: string
  pageNum: number
  pageSize: number
}

const route = useRoute()
const online = route.query.serviceMode === 'ONLINE'
const services = ref<ServiceItem[]>([])
const service = ref(Number(route.query.serviceItemId) || undefined)
const date = ref(typeof route.query.date === 'string' ? route.query.date : '')
const period = ref(Number(route.query.period) || undefined)
const today = clinicToday()
const tomorrow = addClinicDays(today, 1)
const laterDates = Array.from({ length: 28 }, (_, i) => addClinicDays(today, i + 2))
const periods = ['上午', '下午', '夜间']
const sorting = [
  { value: '', label: '综合' },
  ...(online ? [] : [{ value: 'fee_asc', label: '挂号费 ↑' }]),
  { value: 'rating', label: '评分' },
  { value: 'appointment', label: '接诊量' }
]
const expanded = ref(false)
const filterButton = ref<HTMLButtonElement>()
const serviceFailed = ref(false)
const selectedService = computed(() => services.value.find(item => item.id === service.value)?.name)
const filterCount = computed(() => [service.value, date.value, period.value].filter(Boolean).length)

async function fetchServices() {
  serviceFailed.value = false
  try {
    services.value = await listServices()
  } catch {
    serviceFailed.value = true
  }
}

function closeFilters() {
  expanded.value = false
  filterButton.value?.focus({ preventScroll: true })
}

function setTime(day: string, slot?: number) {
  date.value = day
  period.value = slot
  q.hasSlots = false
  reset()
}

function toggleAvailability() {
  if (online) {
    q.onlineOnly = !q.onlineOnly
  } else {
    q.hasSlots = !q.hasSlots
    date.value = ''
    period.value = undefined
  }
  reset()
}

function clearFilters() {
  service.value = undefined
  q.departmentId = null
  setTime('')
}

const context = computed(() => ({
  petId: route.query.petId, referralId: route.query.referralId,
  serviceMode: online ? 'ONLINE' : undefined,
  serviceItemId: online ? undefined : service.value,
  date: online ? undefined : date.value || undefined,
  period: online ? undefined : period.value
}))
const router = useRouter()
const list = ref<DoctorVo[]>([])
const dept = ref<DepartmentVo[]>([])
const deptOptions = computed(() =>
  dept.value.filter((d): d is DepartmentVo & { id: number } => typeof d.id === 'number')
)
const total = ref(0)
const loader = createViewLoader(true)
const phase = computed(() =>
  resolveViewPhase({
    loading: loader.loading.value,
    loadedOnce: loader.loadedOnce.value,
    failed: loader.failed.value,
    hasData: list.value.length > 0
  })
)
const q = reactive<DoctorFilterState>({
  keyword: typeof route.query.keyword === 'string' ? route.query.keyword : '',
  departmentId: typeof route.query.departmentId === 'string' && route.query.departmentId ? Number(route.query.departmentId) : null,
  onlineOnly: route.query.onlineOnly === '1',
  hasSlots: !date.value && !period.value && route.query.hasSlots === '1',
  sort: typeof route.query.sort === 'string' ? route.query.sort : '',
  pageNum: Math.max(1, (typeof route.query.page === 'string' ? parseInt(route.query.page, 10) : 1) || 1),
  pageSize: 10
})

async function load(): Promise<void> {
  const res = await loader.run(async () => {
    await patchUrl()
    return Promise.all([
      doctors({
        serviceMode: online ? 'ONLINE' : 'VISIT',
        ...(online ? {} : {
          clinicId: clinicId.value, clinicOrder: q.sort && mode.value === 'current' ? undefined : clinicOrder.value,
          serviceItemId: service.value, date: date.value || undefined, period: period.value
        }),
        keyword: q.keyword || undefined,
        departmentId: q.departmentId ?? undefined,
        onlineOnly: q.onlineOnly || undefined,
        hasSlots: !online && (q.hasSlots || Boolean(date.value) || Boolean(period.value)) || undefined,
        sort: q.sort || undefined,
        pageNum: q.pageNum,
        pageSize: q.pageSize
      }),
      dept.value.length ? dept.value : departments()
    ])
  })
  if (!res) return
  const [page, ds] = res
  dept.value = ds || []
  list.value = page.records
  total.value = page.total
}

function reset(): void {
  q.pageNum = 1
  void load()
}

function patchUrl() {
  return router.replace({
    query: { ...context.value, onlineOnly: q.onlineOnly ? '1' : undefined, hasSlots: !online && q.hasSlots ? '1' : undefined, keyword: q.keyword || undefined, departmentId: q.departmentId || undefined, sort: q.sort || undefined, page: q.pageNum > 1 ? q.pageNum : undefined }
  })
}

// 原因: 相同的院区排序在定位失败或刷新目录后仍应保留当前页码
if (!online) watch(() => JSON.stringify([clinicId.value, ...clinicOrder.value]), reset)
onMounted(() => {
  if (!online) void fetchServices()
  void loadWithSavedScroll(load)
})
</script>

<template>
  <div class="pc-narrow doctor-list">
    <LoadFailure v-if="loader.refreshFailed.value" message="刷新失败，正在显示上次的结果" @retry="load" />
    <LoadFailure v-if="phase === 'failed'" @retry="load" />
    <div class="list-heading">
      <h1 class="pc-title">{{ online ? '图文问诊 · 全院医生' : '找医生' }}</h1>
      <p class="result-count pc-muted" aria-live="polite">{{ phase === 'failed' ? '暂时无法获取医生列表' : phase === 'initial' || phase === 'refreshing' ? '正在查找医生…' : `共 ${total} 位医生` }}</p>
    </div>

    <ClinicPicker v-if="!online" />
    <div class="filter" @keydown.esc="expanded && closeFilters()">
      <el-input v-model="q.keyword" placeholder="姓名 / 擅长领域 / 职称" aria-label="搜索医生" clearable :prefix-icon="Search"
                @keyup.enter="reset" @clear="reset">
        <template #append><el-button @click="reset">搜索</el-button></template>
      </el-input>
      <div class="sorting" role="radiogroup" aria-label="医生排序">
        <label v-for="item in sorting" :key="item.value">
          <input v-model="q.sort" type="radio" name="doctor-sort" :value="item.value" @change="reset">
          <span>{{ item.label }}</span>
        </label>
      </div>
      <div class="quick-filters">
        <el-select v-model="q.departmentId" placeholder="全部科室" clearable aria-label="按科室筛选"
                   :class="{ selected: q.departmentId }" @change="reset">
          <el-option v-for="d in deptOptions" :key="d.id" :label="d.name" :value="d.id" />
        </el-select>
        <button type="button" class="choice" :aria-pressed="online ? q.onlineOnly : q.hasSlots" @click="toggleAvailability">
          <el-icon v-if="online ? q.onlineOnly : q.hasSlots" aria-hidden="true"><Check /></el-icon>
          {{ online ? '仅看在线' : '近7天有号' }}
        </button>
        <button v-if="!online" ref="filterButton" type="button" class="choice more" aria-controls="visit-filters"
                :aria-expanded="expanded" :class="{ selected: filterCount }" @click="expanded = !expanded">
          <el-icon aria-hidden="true"><Filter /></el-icon>筛选<span v-if="filterCount" class="count">{{ filterCount }}</span>
        </button>
      </div>
      <template v-if="!online">
        <section v-show="expanded" id="visit-filters" class="more-panel" aria-label="就诊筛选">
          <div class="options" role="group" aria-label="服务项目">
            <strong>服务项目</strong>
            <button type="button" :aria-pressed="!service" @click="service = undefined; reset()">不限</button>
            <button v-for="item in services" :key="item.id" type="button" :aria-pressed="service === item.id"
                    @click="service = item.id; reset()">{{ item.name }}</button>
            <button v-if="serviceFailed" type="button" @click="fetchServices">重新加载项目</button>
          </div>
          <div class="options" role="group" aria-label="就诊日期">
            <strong>就诊日期</strong>
            <button type="button" :aria-pressed="!date" @click="setTime('', period)">不限</button>
            <button type="button" :aria-pressed="date === today" @click="setTime(today, period)">今天</button>
            <button type="button" :aria-pressed="date === tomorrow" @click="setTime(tomorrow, period)">明天</button>
            <select aria-label="选择其他就诊日期" :value="laterDates.includes(date) ? date : ''"
                    :class="{ selected: laterDates.includes(date) }"
                    @change="setTime(($event.target as HTMLSelectElement).value, period)">
              <option value="" disabled>其他日期</option>
              <option v-for="day in laterDates" :key="day" :value="day">{{ dayLabel(day) }}</option>
            </select>
          </div>
          <div class="options" role="group" aria-label="就诊时段">
            <strong>就诊时段</strong>
            <button type="button" :aria-pressed="!period" @click="setTime(date)">全天</button>
            <button v-for="(label, index) in periods" :key="label" type="button" :aria-pressed="period === index + 1"
                    @click="setTime(date, index + 1)">{{ label }}</button>
          </div>
          <div class="filter-actions">
            <button type="button" @click="clearFilters">重置筛选</button>
            <button type="button" class="finish" @click="closeFilters">
              查看结果<span v-if="phase === 'ready' || phase === 'empty'">（{{ total }}）</span>
            </button>
          </div>
        </section>
        <div v-if="filterCount && !expanded" class="applied" role="group" aria-label="已选条件">
          <button v-if="service" type="button" :aria-label="'移除' + (selectedService || '已选服务')" @click="service = undefined; reset()">
            {{ selectedService || '已选服务' }}<el-icon aria-hidden="true"><Close /></el-icon>
          </button>
          <button v-if="date" type="button" :aria-label="'移除' + dayLabel(date)" @click="setTime('', period)">
            {{ dayLabel(date) }}<el-icon aria-hidden="true"><Close /></el-icon>
          </button>
          <button v-if="period" type="button" :aria-label="'移除' + periods[period - 1]" @click="setTime(date)">
            {{ date ? '' : '近7天' }}{{ periods[period - 1] }}<el-icon aria-hidden="true"><Close /></el-icon>
          </button>
          <button type="button" class="clear" @click="clearFilters">重置筛选</button>
        </div>
      </template>
    </div>

    <div class="result" :class="{ 'pc-refreshing': phase === 'refreshing' }" :aria-busy="loader.loading.value">
      <DoctorCardSkeleton v-if="phase === 'initial'" />
      <template v-else-if="phase !== 'failed'">
        <DoctorCard v-for="d in list" :key="d.id" :doctor="d" :online="online" :to="{ path: '/doctor/' + d.id, query: context }" />
        <EmptyState v-if="phase === 'empty'" description="没有符合条件的医生，换个科室或关键词试试" />
      </template>
    </div>

    <el-pagination v-if="total > q.pageSize" v-model:current-page="q.pageNum" :page-size="q.pageSize"
                   :total="total" layout="prev, pager, next" background small class="pager"
                   @current-change="load" />
  </div>
</template>

<style scoped>
.doctor-list { padding: 20px var(--page-margin) 32px; }
.list-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 8px 16px; flex-wrap: wrap; margin-bottom: 16px; }
.list-heading h1.pc-title { margin: 0; line-height: 1.4; }
.filter { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; align-items: center; }
.filter > .el-input, .more-panel, .applied { grid-column: 1 / -1; }
.filter :deep(.el-input__wrapper) { border-radius: var(--radius-md) 0 0 var(--radius-md); }
.filter :deep(.el-input-group__append) { border-radius: 0 var(--radius-md) var(--radius-md) 0; padding-inline: 20px; }
.sorting, .quick-filters, .options, .filter-actions, .applied { display: flex; align-items: center; gap: 8px; }
.sorting { justify-content: space-between; max-width: 300px; gap: 0; }
.sorting label { position: relative; cursor: pointer; }
.sorting input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; margin: 0; }
.sorting span { display: grid; min-height: 44px; min-width: 44px; padding: 0 4px; place-items: center; color: var(--color-muted); }
.sorting input:checked + span { color: var(--color-ink); font-weight: 700; }
.sorting span::after { content: ''; position: absolute; bottom: 2px; width: 20px; height: 3px; border-radius: var(--radius-full); transition: background-color .18s var(--ease); }
.sorting input:checked + span::after { background-color: currentColor; }
.sorting input:focus-visible + span { outline: 2px solid var(--color-ink); border-radius: var(--radius-sm); }
.filter :where(.quick-filters, .more-panel, .applied) button, .options select { display: inline-flex; gap: 5px; align-items: center; justify-content: center; min-height: 44px; padding: 0 12px; font: inherit; color: var(--color-ink); cursor: pointer; border: 1px solid var(--color-hairline); border-radius: var(--radius-md); background: var(--color-canvas); }
.filter .choice .el-icon, .applied .el-icon { font-size: 16px; }
.quick-filters .el-select { width: 124px; min-width: 0; }
.quick-filters :deep(.el-select__wrapper) { min-height: 44px; padding-inline: 12px; border-radius: var(--radius-md); box-shadow: none; background: var(--color-canvas); border: 1px solid var(--color-hairline); }
.quick-filters :deep(.el-select__placeholder) { color: var(--color-ink); }
.quick-filters :deep(.el-select__wrapper.is-focused), .quick-filters :deep(.selected .el-select__wrapper), .filter .choice.selected { border-color: var(--color-ink); }
.filter .choice { white-space: nowrap; transition: background-color .18s var(--ease), border-color .18s var(--ease), color .18s var(--ease); }
.more .count { min-width: 18px; border-radius: var(--radius-full); font-size: 12px; line-height: 18px; background: var(--color-ink); color: var(--color-on-primary); }
.more[aria-expanded="true"] .count { background: var(--color-canvas); color: var(--color-ink); }
.filter .choice[aria-pressed="true"], .filter .choice[aria-expanded="true"], .filter .options [aria-pressed="true"], .options select.selected, .filter .finish { background: var(--color-ink); color: var(--color-on-primary); border-color: var(--color-ink); }
.more-panel { background: var(--color-canvas); padding: 16px; border: 1px solid var(--color-hairline-soft); border-radius: var(--radius-lg); }
.options, .applied { flex-wrap: wrap; }
.options + .options { margin-top: 12px; }
.options strong { width: 72px; }
.options button, .options select { background: var(--color-surface-soft); border-color: transparent; border-radius: var(--radius-sm); }
.options select { max-width: 100%; padding-inline: 8px; }
.options option { background: var(--color-canvas); color: var(--color-ink); }
.filter-actions { justify-content: flex-end; padding-top: 12px; margin-top: 16px; border-top: 1px solid var(--color-hairline-soft); }
.applied button { font-size: var(--font-meta); padding-inline: 10px; }
.applied .clear { background: transparent; border-color: transparent; color: var(--color-muted); }
@media (hover: hover) {
  .filter :where(.quick-filters, .more-panel, .applied) button:hover, .options select:hover { border-color: var(--color-ink); }
  .sorting label:hover span { color: var(--color-ink); }
}
.result { display: grid; gap: 12px; margin-top: 12px; min-height: 200px; align-items: stretch; }
.pager { justify-content: center; margin-top: 16px; }
.result-count { margin: 0; }
.result > .el-empty { grid-column: 1 / -1; }
@media (max-width: 639px) {
  .filter { grid-template-columns: minmax(0, 1fr); row-gap: 8px; }
  .sorting { max-width: none; }
  .quick-filters .el-select { flex: 1; }
  .quick-filters .choice { flex: 0 0 auto; }
  .more-panel { padding: 12px; }
  .options strong { width: 100%; }
  .filter-actions button { flex: 1; }
}
@media (max-width: 419px) {
  .quick-filters, .options { gap: 6px; }
  .quick-filters .choice, .options button { padding-inline: 8px; }
  .quick-filters :deep(.el-select__wrapper) { padding-inline: 8px; }
}
@media (max-width: 359px) {
  .quick-filters .choice { font-size: var(--font-meta); padding-inline: 6px; }
  .quick-filters .choice[aria-pressed="true"] .el-icon { display: none; }
  .options select:not(.selected) { width: 96px; }
  .options button { padding-inline: 6px; }
  .options { gap: 4px; }
}
@media (max-width: 309px) {
  .quick-filters { flex-wrap: wrap; }
  .quick-filters .el-select { flex-basis: 100%; }
  .quick-filters .choice { flex-grow: 1; }
  .sorting span { padding: 0; font-size: var(--font-meta); }
}
@media (min-width: 640px) {
  .result { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
