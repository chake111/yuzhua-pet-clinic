<script setup lang="ts">
import EmptyState from '@/components/EmptyState.vue'
import { loadWithSavedScroll } from '@/utils/listScroll'
import LoadFailure from '@/components/LoadFailure.vue'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import ClinicPicker from '@/components/ClinicPicker.vue'
import { clinicId, clinicOrder, listServices, type ServiceItem } from '@/composables/nearby'
import { addClinicDays, clinicToday } from '@/utils/clinicTime'
import { useRoute, useRouter } from 'vue-router'
import { Search } from '@element-plus/icons-vue'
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
  hasSlots: route.query.hasSlots === '1',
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
          clinicId: clinicId.value, clinicOrder: clinicOrder.value,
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
  if (!online) void listServices().then(rows => { services.value = rows }).catch(() => undefined)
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
    <div class="filter">
      <el-input v-model="q.keyword" placeholder="姓名 / 擅长领域 / 职称" aria-label="搜索医生" clearable :prefix-icon="Search"
                @keyup.enter="reset" @clear="reset">
        <template #append><el-button @click="reset">搜索</el-button></template>
      </el-input>
      <el-select v-model="q.departmentId" placeholder="全部科室" clearable aria-label="按科室筛选"
                 @change="reset">
        <el-option v-for="d in deptOptions" :key="d.id" :label="d.name" :value="d.id" />
      </el-select>
      <el-radio-group v-model="q.sort" size="small" @change="reset">
        <el-radio-button value="">综合</el-radio-button>
        <el-radio-button v-if="!online" value="fee_asc">挂号费 ↑</el-radio-button>
        <el-radio-button value="rating">评分</el-radio-button>
        <el-radio-button value="appointment">接诊量</el-radio-button>
      </el-radio-group>
      <template v-if="!online">
        <el-select v-model="service" placeholder="服务项目" clearable aria-label="按服务筛选" @change="reset">
          <el-option v-for="item in services" :key="item.id" :label="item.name" :value="item.id" />
        </el-select>
        <input v-model="date" type="date" aria-label="就诊日期" :min="today" :max="addClinicDays(today, 29)" @change="reset">
        <el-select v-model="period" clearable placeholder="全天" aria-label="就诊时段" @change="reset">
          <el-option v-for="(label, index) in ['上午','下午','夜间']" :key="index" :value="index + 1" :label="label" />
        </el-select>
        <el-checkbox v-if="!date && !period" v-model="q.hasSlots" @change="reset">近 7 天有号</el-checkbox>
        <span v-else class="pc-muted">所选时段有号</span>
      </template>
      <el-checkbox v-else v-model="q.onlineOnly" @change="reset">仅看在线</el-checkbox>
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
.filter { display: grid; grid-template-columns: minmax(104px, 1fr) minmax(0, 1.65fr); gap: 12px 10px; align-items: center; }
.filter > .el-input { grid-column: 1 / -1; }
.filter :deep(.el-input__wrapper) { border-radius: var(--radius-md) 0 0 var(--radius-md); }
.filter :deep(.el-input-group__append) { border-radius: 0 var(--radius-md) var(--radius-md) 0; padding-inline: 16px; }
.filter > .el-select { min-width: 0; }
.filter input[type=date] { min-width: 0; min-height: 44px; color: var(--color-ink); border: 1px solid var(--color-hairline-soft); border-radius: var(--radius-md); padding: 0 8px; background: var(--color-canvas); }
.filter :deep(.el-select__wrapper) { min-height: 44px; padding-inline: 10px; box-shadow: none; background: var(--color-canvas); border: 1px solid var(--color-hairline-soft); }
.filter :deep(.el-select__wrapper.is-focused) { border-color: var(--color-ink); }
.result { display: grid; gap: 12px; margin-top: 20px; min-height: 200px; align-items: stretch; }
.pager { justify-content: center; margin-top: 16px; }
.result-count { margin: 0; }
.result > .el-empty { grid-column: 1 / -1; }
.filter :deep(.el-radio-button__inner) { min-height: 44px; padding-inline: 6px; font-size: 13px; display: flex; align-items: center; justify-content: center; transition: color .18s var(--ease), background-color .18s var(--ease); }
.filter .el-radio-group { display: flex; flex-wrap: nowrap; }
.filter :deep(.el-radio-button) { flex: 1; }
@media (max-width: 359px) { .doctor-list { padding-inline: 16px; } .filter { column-gap: 8px; } }
@media (max-width: 279px) { .filter { grid-template-columns: minmax(0, 1fr); } }
@media (min-width: 640px) {
  .filter { grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); }
  .result { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
