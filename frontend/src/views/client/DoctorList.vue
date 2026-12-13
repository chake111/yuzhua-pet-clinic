<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { DepartmentVo, DoctorVo } from '@/api/types'
import { departments, doctors } from '@/api/user'
import ClinicPicker from '@/components/ClinicPicker.vue'
import DoctorCard from '@/components/DoctorCard.vue'
import DoctorCardSkeleton from '@/components/DoctorCardSkeleton.vue'
import EmptyState from '@/components/EmptyState.vue'
import LoadFailure from '@/components/LoadFailure.vue'
import { clinicId, clinicOrder, mode } from '@/composables/nearby'
import { DOCTORS_PER_PAGE, doctorQueries, readDoctorSearch, type DoctorFilters } from '@/domain/doctorSearch'
import { loadWithSavedScroll } from '@/utils/listScroll'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import DoctorFilterBar from './components/DoctorFilterBar.vue'

const route = useRoute()
const router = useRouter()
const search = reactive(readDoctorSearch(route.query))
const queries = computed(() => doctorQueries(search, route.query, {
  clinicId: clinicId.value,
  order: clinicOrder.value,
  byLocation: mode.value === 'current'
}))

const list = ref<DoctorVo[]>([])
const departmentOptions = ref<DepartmentVo[]>([])
const total = ref(0)
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({
  loading: loader.loading.value,
  loadedOnce: loader.loadedOnce.value,
  failed: loader.failed.value,
  hasData: list.value.length > 0
}))
const resultCount = computed(() => phase.value === 'ready' || phase.value === 'empty' ? total.value : undefined)
const resultLabel = computed(() => {
  if (phase.value === 'failed') return '暂时无法获取医生列表'
  return resultCount.value === undefined ? '正在查找医生…' : `共 ${resultCount.value} 位医生`
})

async function load() {
  const { list: query, request } = queries.value
  const result = await loader.run(async () => {
    await router.replace({ query })
    return Promise.all([
      doctors(request),
      departmentOptions.value.length ? departmentOptions.value : departments()
    ])
  })
  if (!result) return
  const [page, options] = result
  departmentOptions.value = options || []
  list.value = page.records
  total.value = page.total
}

function applyFilters(changes?: Partial<DoctorFilters>) {
  if (changes) Object.assign(search.filters, changes)
  search.page = 1
  void load()
}

// 原因: 相同的院区排序在定位失败或刷新目录后仍应保留当前页码
if (!search.online) {
  watch([() => clinicId.value, () => clinicOrder.value.join(',')], () => applyFilters())
}
onMounted(() => loadWithSavedScroll(load))
</script>

<template>
  <div class="pc-narrow doctor-list">
    <LoadFailure v-if="loader.refreshFailed.value" message="刷新失败，正在显示上次的结果" @retry="load" />
    <LoadFailure v-if="phase === 'failed'" @retry="load" />
    <div class="list-heading">
      <h1 class="pc-title">{{ search.online ? '图文问诊 · 全院医生' : '找医生' }}</h1>
      <p class="result-count pc-muted" aria-live="polite">{{ resultLabel }}</p>
      <ClinicPicker v-if="!search.online" />
    </div>
    <DoctorFilterBar v-model:keyword="search.keyword" :filters="search.filters" :online="search.online"
                     :departments="departmentOptions" :result-count="resultCount" @apply="applyFilters" />

    <div class="result" :class="{ 'pc-refreshing': phase === 'refreshing' }" :aria-busy="loader.loading.value">
      <DoctorCardSkeleton v-if="phase === 'initial'" />
      <template v-else-if="phase !== 'failed'">
        <DoctorCard v-for="doctor in list" :key="doctor.id" :doctor="doctor" :online="search.online"
                    :to="{ path: '/doctor/' + doctor.id, query: queries.detail }" />
        <EmptyState v-if="phase === 'empty'" description="没有符合条件的医生，换个科室或关键词试试" />
      </template>
    </div>

    <el-pagination v-if="total > DOCTORS_PER_PAGE" v-model:current-page="search.page" :page-size="DOCTORS_PER_PAGE"
                   :total="total" layout="prev, pager, next" background small class="pager"
                   @current-change="load" />
  </div>
</template>

<style scoped>
.doctor-list { padding: 20px var(--page-margin) 32px; }
.list-heading { display: flex; align-items: center; gap: 8px; margin-bottom: 16px; }
.list-heading h1.pc-title { margin: 0; line-height: 1.4; }
.result { display: grid; gap: 12px; margin-top: 12px; min-height: 200px; align-items: stretch; }
.pager { justify-content: center; margin-top: 16px; }
.result-count { margin: 0 auto 0 0; }
.list-heading :is(h1, .result-count) { flex: none; }
.result > .el-empty { grid-column: 1 / -1; }
@media (min-width: 640px) {
  .result { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
