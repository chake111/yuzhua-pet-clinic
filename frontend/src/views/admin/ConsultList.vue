<script setup lang="ts">
import { useTableColumns } from '@/composables/useTableColumns'
const { container, visible, pin } = useTableColumns([['患者', 160], ['操作', 150], ['宠物', 110], ['会话状态', 104], ['最近一条', 220], ['时间', 104], ['症状', 180]])
import { useRoute, useRouter } from 'vue-router'
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { ConsultSessionVo, Schema } from '@/api/types'
import { acceptConsult, consultSessions } from '@/api/admin'
import { SESSION_STATUS, options, tagType, text } from '@/utils/dict'
import { maskPhone, since } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import LoadFailure from '@/components/LoadFailure.vue'
import StatusChip from '@/components/StatusChip.vue'

const ALL = 'all'
const rows = ref<ConsultSessionVo[]>([])
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({ loading: loader.loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: rows.value.length > 0 }))
const tab = ref(ALL)
const busyId = ref<number | null>(null)
const router = useRouter()
const route = useRoute()
const pageNum = ref(Math.max(1, Number(route.query.page) || 1))
if (['0', '1', '2'].includes(String(route.query.status))) tab.value = String(route.query.status)
const total = ref(0)

async function load(): Promise<void> {
  const query = { status: tab.value === ALL ? undefined : tab.value, page: pageNum.value > 1 ? pageNum.value : undefined }
  if (router.resolve({ path: route.path, query }).fullPath !== route.fullPath) void router.replace({ query })
  const page = await loader.run(() =>
    consultSessions({
      pageNum: pageNum.value,
      pageSize: 20,
      status: tab.value === ALL ? undefined : (Number(tab.value) as Schema<'ConsultSessionStatus'>)
    })
  )
  if (!page) return
  rows.value = page.records
  total.value = page.total
}

async function accept(row: ConsultSessionVo): Promise<void> {
  if (row.id == null) return
  busyId.value = row.id
  try {
    await acceptConsult(row.id)
    ElMessage.success('已接诊，可以开始沟通了')
    await router.push('/admin/consult/' + row.id)
  } finally {
    busyId.value = null
  }
}

const tabOptions = computed(() => [
  { label: '全部', value: ALL },
  ...options(SESSION_STATUS).map((o) => ({ label: o.label, value: String(o.value) }))
])
const unreadTotal = computed(() => rows.value.reduce((n, s) => n + (s.myUnread || 0), 0))

let timer: ReturnType<typeof setInterval>
onMounted(() => {
  void load()
  timer = setInterval(() => { if (!document.hidden && !loader.loading.value) void load() }, 30000)
})
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <div class="page">
    <div class="pc-card filter">
      <el-segmented v-model="tab" :options="tabOptions" @change="pageNum = 1; load()" />
      <div class="sp" />
      <el-skeleton-item v-if="phase === 'initial'" class="sk sk-inline" aria-hidden="true" />
      <span v-else-if="phase !== 'failed'" class="pc-muted tip">共 {{ total }} 场 · 本页未读 {{ unreadTotal }} 条</span>
      <el-button :loading="loader.loading.value" @click="load">刷新</el-button>
    </div>

    <div ref="container" class="pc-card pc-scroll-x" tabindex="0" role="region" aria-label="问诊会话列表" :aria-busy="loader.loading.value">
      <LoadFailure v-if="loader.refreshFailed.value" message="刷新失败，正在显示上次的结果" @retry="load" />
    <LoadFailure v-if="phase === 'failed'" @retry="load" />
      <div v-else :class="{ 'pc-refreshing': phase === 'refreshing' }">
        <el-table :data="rows" :empty-text="phase === 'empty' ? '还没有患者发起问诊' : ''">
          <template #empty>
            <div v-if="phase === 'initial'" class="sk-table" aria-hidden="true">
              <el-skeleton-item v-for="i in 6" :key="i" class="sk sk-table-row" />
            </div>
            <span v-else-if="phase === 'empty'">还没有患者发起问诊</span>
          </template>
        <el-table-column label="患者" min-width="160">
          <template #default="{ row }">
            <div class="who">
              <div class="name">
                <b>{{ row.userNickname || '未命名用户' }}</b>
                <el-badge :value="row.myUnread" :hidden="!row.myUnread" :max="99" />
              </div>
              <span class="pc-muted">{{ maskPhone(row.userPhone) }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column v-if="visible.has('宠物')" label="宠物" min-width="110">
          <template #default="{ row }">{{ row.petName || '—' }}</template>
        </el-table-column>
        <el-table-column v-if="visible.has('症状')" label="症状" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">
            <span v-if="row.symptom">{{ row.symptom }}</span>
            <span v-else class="pc-muted">未填写</span>
          </template>
        </el-table-column>
        <el-table-column v-if="visible.has('会话状态')" label="会话状态" width="104">
          <template #default="{ row }">
            <StatusChip :tone="tagType(SESSION_STATUS, row.status)">
              {{ text(SESSION_STATUS, row.status) }}
            </StatusChip>
          </template>
        </el-table-column>
        <el-table-column v-if="visible.has('最近一条')" label="最近一条" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">
            <span v-if="row.lastMessage">{{ row.lastMessage }}</span>
            <span v-else class="pc-muted">患者还没开口，可以主动问一句情况</span>
          </template>
        </el-table-column>
        <el-table-column v-if="visible.has('时间')" label="时间" width="104">
          <template #default="{ row }">
            <span class="pc-muted">{{ since(row.lastMessageTime || row.createTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="150" :fixed="pin ? 'right' : false" >
          <template #default="{ row }">
            <el-button v-if="row.status === 0" link type="primary" size="small"
                       :loading="busyId === row.id" @click="accept(row as ConsultSessionVo)">接诊</el-button>
            <router-link :to="`/admin/consult/${row.id}`" custom v-slot="{ href, navigate }">
              <el-button tag="a" :href="href" link type="primary" size="small" @click="navigate">进入会话</el-button>
            </router-link>
          </template>
        </el-table-column>
        </el-table>
      </div>
      <el-pagination v-if="phase !== 'failed' && total > 20" v-model:current-page="pageNum" :page-size="20" :total="total"
                     layout="total, prev, pager, next" @current-change="load" />
    </div>
  </div>
</template>

<style scoped>
.sp { flex: 1; }
.tip { font-size: 12px; }
.who { display: flex; flex-direction: column; line-height: 1.35; }
.who .name { display: flex; align-items: center; gap: 6px; }
.who b { font-size: 13px; font-weight: 600; }
.who .pc-muted { font-size: 12px; }
:deep(.el-table__empty-text:has(.sk-table)) { width: 100%; padding: 0 12px; line-height: normal; }
</style>
