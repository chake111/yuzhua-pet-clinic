<script setup lang="ts">
import { useRouteQuerySync } from '@/composables/useRouteQuerySync'
import { useRoute } from 'vue-router'
import EmptyState from '@/components/EmptyState.vue'
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { ScheduleVo, Schema } from '@/api/types'
import { schedulePage } from '@/api/admin'
import { PERIOD, WORK_STATUS, options, text } from '@/utils/dict'
import { addClinicDays, clinicToday, weekdayLabel } from '@/utils/clinicTime'
import { slotEnded, toDate } from '@/utils/format'
import { groupSlotsByDate, localNow } from '@/domain/schedule'
import { resolveScheduleSlotState } from '@/domain/scheduleFormRules'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import StatusChip from '@/components/StatusChip.vue'
import LoadFailure from '@/components/LoadFailure.vue'

type DatedSchedule = ScheduleVo & { workDate: string }

const rows = ref<ScheduleVo[]>([])
const total = ref(0)
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({
  loading: loader.loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: rows.value.length > 0
}))
const q = reactive<{ pageNum: number; pageSize: number; days: string[]; status: Schema<'EnableStatus'> | null }>({
  pageNum: 1, pageSize: 20, days: [clinicToday(), addClinicDays(clinicToday(), 13)], status: null
})
const now = ref(localNow())
const groups = computed(() =>
  groupSlotsByDate(rows.value.filter((r): r is DatedSchedule => Boolean(r.workDate))).map((group) => ({
    ...group,
    list: [...group.list].sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''))
  }))
)
const slotState = (row: ScheduleVo) => resolveScheduleSlotState(row, now.value, slotEnded)
const weekday = (date: string): string => weekdayLabel(date, 'long')
const filters = useRouteQuerySync(q)
const initial = useRoute().query
if (typeof initial.start === 'string' && typeof initial.end === 'string') q.days = [initial.start, initial.end]
function resetFilters() {
  filters.reset()
  search()
}
let timer: ReturnType<typeof setInterval> | undefined

async function load(): Promise<void> {
  filters.sync({ start: q.days?.[0], end: q.days?.[1] })
  const page = await loader.run(() =>
    schedulePage({
      pageNum: q.pageNum,
      pageSize: q.pageSize,
      ascending: true,
      start: q.days?.[0] || undefined,
      end: q.days?.[1] || undefined,
      status: q.status ?? undefined
    })
  )
  if (page === undefined) return
  rows.value = page.records
  total.value = page.total
}

function search(): void {
  q.pageNum = 1
  void load()
}

onMounted(() => { void load(); timer = setInterval(() => { now.value = localNow() }, 30000) })
onBeforeUnmount(() => {
  loader.reset()
  clearInterval(timer)
})
</script>

<template>
  <div class="page schedule-page">
    <div class="pc-card schedule-filters">
      <div class="filter-field dates">
        <label>出诊日期</label>
        <el-date-picker v-model="q.days" type="daterange" value-format="YYYY-MM-DD"
                        start-placeholder="开始日期" end-placeholder="结束日期" aria-label="出诊日期范围" @change="search" />
      </div>
      <el-button @click="resetFilters">重置</el-button>
      <el-button :loading="loader.loading.value" @click="load">刷新</el-button>
      <el-button-group>
        <el-button v-for="n in [1, 7, 14]" :key="n" @click="q.days = [clinicToday(), addClinicDays(clinicToday(), n - 1)]; search()">{{ n === 1 ? '今天' : '未来 ' + n + ' 天' }}</el-button>
      </el-button-group>
      <div class="filter-field status-filter">
        <label>排班状态</label>
        <el-select v-model="q.status" placeholder="全部状态" aria-label="排班状态" clearable @change="search">
          <el-option v-for="o in options(WORK_STATUS)" :key="o.value" :label="o.label" :value="o.value" />
        </el-select>
      </div>
    </div>

    <div class="pc-card schedule-list" :aria-busy="loader.loading.value">
      <header class="list-heading">
        <h2>出诊安排</h2>
        <el-skeleton-item v-if="phase === 'initial'" class="sk sk-inline" aria-hidden="true" />
        <span v-else-if="phase !== 'failed'">共 {{ total }} 个时段<span v-if="total > q.pageSize"> · 本页 {{ rows.length }} 个</span></span>
      </header>
      <LoadFailure v-if="phase === 'failed'" @retry="load" />
      <div v-else-if="phase === 'initial'" class="sk-stack" aria-hidden="true">
        <div v-for="i in 4" :key="i" class="sk-day">
          <div class="sk-stack sk-day-head">
            <el-skeleton-item class="sk sk-line sk-day-date" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-day-week" />
          </div>
          <div class="sk-row sk-day-slot">
            <el-skeleton-item class="sk sk-line sk-w-45" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-25" />
            <el-skeleton-item class="sk sk-pill sk-day-chip" />
          </div>
        </div>
      </div>
      <template v-else>
        <div :class="{ 'pc-refreshing': phase === 'refreshing' }">
          <section v-for="group in groups" :key="group.date" class="day-group" :aria-label="group.date + '排班'">
            <header class="day-heading">
              <time :datetime="group.date">{{ toDate(group.date) }}</time>
              <span>{{ weekday(group.date) }}</span>
              <b v-if="group.date === now.date" class="today">今天</b>
            </header>
            <ul class="slots">
              <li v-for="row in group.list" :key="row.id" class="slot-row">
                <div class="slot-time">
                  <router-link :to="{ path: '/admin/appointments', query: { day: row.workDate } }">当日预约</router-link>
                  <span class="period">{{ text(PERIOD, row.period) }}</span>
                  <strong>{{ row.startTime?.slice(0, 5) }} – {{ row.endTime?.slice(0, 5) }}</strong>
                </div>
                <div class="capacity"><span>剩余</span> <b>{{ row.remainNum }}</b><span> / 总量 {{ row.totalNum }}</span></div>
                <StatusChip class="slot-status" :tone="slotState(row).tone" size="lg">{{ slotState(row).label }}</StatusChip>
              </li>
            </ul>
          </section>
          <EmptyState v-if="phase === 'empty'" description="没有符合条件的排班" />
        </div>
        <el-pagination v-if="total > q.pageSize" v-model:current-page="q.pageNum" :page-size="q.pageSize"
                       :total="total" layout="prev, pager, next" :pager-count="5" background small class="pager" @current-change="load" />
      </template>
    </div>
  </div>
</template>

<style scoped>
.schedule-page { display: flex; flex-direction: column; gap: 16px; max-width: 1080px; }
.schedule-filters { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 16px; padding: 20px 24px; }
.filter-field { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.filter-field label { color: var(--color-muted); font-size: 14px; line-height: 1.5; }
.dates { width: 320px; max-width: 100%; }
.dates :deep(.el-date-editor) { width: 100%; min-width: 0; }
.status-filter { width: 180px; }
.schedule-list { container-type: inline-size; container-name: schedule-list; padding: 24px; min-height: 200px; }
.sk-day { display: grid; grid-template-columns: 164px minmax(0, 1fr); gap: 16px; padding: 18px 0; border-top: 1px solid var(--color-hairline-soft); align-items: center; }
.sk-day-head { gap: 8px; }
.sk-day-date { width: 108px; }
.sk-day-week { width: 64px; }
.sk-day-slot { justify-content: space-between; }
.sk-day-chip { width: 72px; flex-shrink: 0; }
.list-heading { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px 16px; margin-bottom: 24px; }
.list-heading h2 { font-size: 18px; line-height: 1.5; margin: 0; font-weight: 600; }
.list-heading > span { font-size: 14px; line-height: 1.6; color: var(--color-muted); }
.day-group { display: grid; grid-template-columns: 164px minmax(0, 1fr); border-top: 1px solid var(--color-hairline-soft); }
.day-heading { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 22px 16px 22px 0; }
.day-heading time { font-size: 16px; line-height: 1.6; font-weight: 600; font-variant-numeric: tabular-nums; }
.day-heading > span { font-size: 14px; color: var(--color-muted); }
.today { font-size: 13px; line-height: 1.6; font-weight: 500; color: var(--color-ink); background: var(--color-surface-strong); padding: 2px 8px; border-radius: var(--radius-xs); }
.slots { padding: 0; margin: 0; list-style: none; min-width: 0; }
.slot-row { display: grid; grid-template-columns: minmax(180px, 1fr) minmax(150px, .8fr) auto; align-items: center; gap: 16px; padding: 16px 0; }
.slot-row + .slot-row { border-top: 1px solid var(--color-hairline-soft); }
.slot-time { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.period { font-size: 14px; color: var(--color-muted); }
.slot-time strong { font-size: 16px; font-weight: 600; line-height: 1.6; font-variant-numeric: tabular-nums; }
.capacity { font-size: 14px; line-height: 1.6; color: var(--color-muted); font-variant-numeric: tabular-nums; }
.capacity b { font-size: 18px; font-weight: 600; color: var(--color-ink); }
.slot-status { justify-self: end; }
@container schedule-list (max-width: 750px) {
  .day-group { grid-template-columns: 140px minmax(0, 1fr); }
  .slot-row { grid-template-columns: 1fr auto; gap: 8px 12px; }
  .slot-time, .capacity { grid-column: 1; }
  .slot-status { grid-column: 2; grid-row: 1 / 3; }
}
@container schedule-list (max-width: 450px) {
  .day-group { display: block; }
  .day-heading { flex-direction: row; align-items: center; flex-wrap: wrap; gap: 8px; padding: 16px 0 4px; }
}
@media (max-width: 600px) {
  .schedule-filters, .schedule-list { padding: 16px; }
  .filter-field { width: 100%; }
  .day-group { display: block; }
  .day-heading { flex-direction: row; align-items: center; flex-wrap: wrap; gap: 8px; padding: 16px 0 4px; }
  .slot-row { padding: 16px 0; }
  .slot-time { gap: 8px; }
  .list-heading { margin-bottom: 16px; }
}
@media (max-width: 380px) {
  .slot-row { display: flex; flex-wrap: wrap; gap: 8px 12px; }
  .slot-time { width: 100%; }
  .slot-status { margin-left: auto; }
}
</style>
