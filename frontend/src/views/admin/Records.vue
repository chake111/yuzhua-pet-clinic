<script setup lang="ts">
import { useTableColumns } from '@/composables/useTableColumns'
const { container, visible, pin } = useTableColumns([['宠物', 120], ['操作', 88], ['医生', 110], ['就诊日期', 112], ['诊断', 170], ['病历号', 170], ['复诊', 112], ['科室', 100], ['主诉', 150]])
import { useRouteQuerySync } from '@/composables/useRouteQuerySync'
import { computed, onMounted, reactive, ref } from 'vue'
import { Search } from '@element-plus/icons-vue'
import type { DoctorVo, MedicalRecordVo } from '@/api/types'
import { doctorPage, recordPage } from '@/api/admin'
import { useAdminStore } from '@/stores/admin'
import { toDate } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import LoadFailure from '@/components/LoadFailure.vue'

type DoctorOption = DoctorVo & { id: number }

interface RecordFilterState {
  pageNum: number
  pageSize: number
  doctorId: number | null
  keyword: string
}

const store = useAdminStore()
const rows = ref<MedicalRecordVo[]>([])
const total = ref(0)
const loader = createViewLoader(true)
const { loading } = loader
const phase = computed(() => resolveViewPhase({ loading: loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: rows.value.length > 0 }))
const doctors = ref<DoctorOption[]>([])
const q = reactive<RecordFilterState>({ pageNum: 1, pageSize: 20, doctorId: null, keyword: '' })
const filters = useRouteQuerySync(q)
// 原因: 翻页与操作刷新沿用已提交筛选快照，避免未点查询的草稿生效
let applied: RecordFilterState = { ...q }

async function load(): Promise<void> {
  filters.sync()
  const page = await loader.run(() => recordPage({
    pageNum: q.pageNum,
    pageSize: q.pageSize,
    doctorId: applied.doctorId ?? undefined,
    keyword: applied.keyword.trim() || undefined
  }))
  if (!page) return
  rows.value = page.records
  total.value = page.total
}

function reset() {
  filters.reset()
  search()
}

function search(): void {
  applied = { ...q }
  q.pageNum = 1
  void load()
}

onMounted(() => {
  if (store.isAdmin) {
    void doctorPage({ pageNum: 1, pageSize: 100 })
      .then((p) => { doctors.value = p.records.filter((d): d is DoctorOption => d.id != null) })
      .catch(() => {})
  }
  void load()
})
</script>

<template>
  <div class="page">
    <div class="pc-card filter">
      <el-input @clear="search" v-model="q.keyword" placeholder="病历号 / 诊断 / 主诉" clearable class="w220" :prefix-icon="Search"
                @keyup.enter="search" />
      <el-select v-if="store.isAdmin" v-model="q.doctorId" placeholder="全部医生" clearable filterable class="w150">
        <el-option v-for="d in doctors" :key="d.id" :label="d.name" :value="d.id" />
      </el-select>
      <div class="sp" />
      <el-button @click="reset">重置</el-button>
      <el-button :loading="loading" @click="search">查询</el-button>
    </div>

    <LoadFailure v-if="loader.refreshFailed.value" message="刷新失败，正在显示上次的结果" @retry="load" />
    <LoadFailure v-if="phase === 'failed'" @retry="load" />

    <div v-else ref="container" class="pc-card pc-scroll-x" tabindex="0" role="region" aria-labelledby="admin-records-summary" :aria-busy="loading">
      <div id="admin-records-summary" class="admin-list-summary"><b>病历列表</b><el-skeleton-item v-if="phase === 'initial'" class="sk sk-inline" aria-hidden="true" /><span v-else>共 {{ total }} 条</span></div>
      <el-table :data="rows" :class="{ 'pc-refreshing': phase === 'refreshing' }">
        <template #empty>
          <div v-if="phase === 'initial'" class="sk-table" aria-hidden="true"><div v-for="i in 7" :key="i" class="sk-table-row"><el-skeleton-item v-for="c in 4" :key="c" class="sk sk-line" /></div></div>
          <span v-else-if="phase === 'empty'">还没有病历记录</span>
        </template>
        <el-table-column v-if="visible.has('病历号')" label="病历号" min-width="170">
          <template #default="{ row }">
            <router-link class="link" :to="`/admin/record/${row.id}`">{{ row.recordNo }}</router-link>
          </template>
        </el-table-column>
        <el-table-column v-if="visible.has('就诊日期')" label="就诊日期" width="112">
          <template #default="{ row }">{{ toDate(row.visitDate) }}</template>
        </el-table-column>
        <el-table-column label="宠物" min-width="120">
          <template #default="{ row }">{{ row.petName }}<span class="pc-muted">（{{ row.petSpecies }}）</span></template>
        </el-table-column>
        <el-table-column v-if="!store.isDoctor" label="医生" min-width="110">
          <template #default="{ row }">{{ row.doctorName }} <span class="pc-muted">{{ row.doctorTitle }}</span></template>
        </el-table-column>
        <el-table-column v-if="visible.has('科室')" label="科室" min-width="100" prop="departmentName" />
        <el-table-column v-if="visible.has('主诉')" label="主诉" min-width="150" show-overflow-tooltip prop="chiefComplaint" />
        <el-table-column v-if="visible.has('诊断')" label="诊断" min-width="170" show-overflow-tooltip prop="diagnosis" />
        <el-table-column v-if="visible.has('复诊')" label="复诊" width="112">
          <template #default="{ row }">
            <span v-if="row.nextVisitDate" class="warm">{{ toDate(row.nextVisitDate) }}</span>
            <span v-else class="pc-muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="88" :fixed="pin ? 'right' : false" >
          <template #default="{ row }">
            <router-link :to="`/admin/record/${row.id}`" custom v-slot="{ href, navigate }">
              <el-button tag="a" :href="href" link type="primary" size="small" @click="navigate">查看</el-button>
            </router-link>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination v-if="total > q.pageSize" v-model:current-page="q.pageNum" :page-size="q.pageSize"
                     :total="total" layout="total, prev, pager, next" background small class="pager" @current-change="load" />
    </div>
  </div>
</template>

<style scoped>
.sp { flex: 1; }
.w150 { width: 150px; }
.w220 { width: 220px; }
.link { color: var(--color-ink); font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 13px; }
.warm { color: var(--color-warning); }
:deep(.el-table__empty-text:has(.sk-table)) { width: 100%; padding: 0 12px; line-height: normal; }
</style>
