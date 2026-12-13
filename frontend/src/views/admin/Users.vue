<script setup lang="ts">
import { useRouteQuerySync } from '@/composables/useRouteQuerySync'
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import type { Schema, UserDetailVo, UserVo } from '@/api/types'
import { ElMessageBox } from '@/utils/messageBox'
import { userDetail, userPage, userStatus } from '@/api/admin'
import { ACCOUNT_STATUS, APPT_STATUS, PERIOD, PET_GENDER, USER_GENDER, options, tagType, text } from '@/utils/dict'
import { money, toDate, toDateTime } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import LoadFailure from '@/components/LoadFailure.vue'
import StatusChip from '@/components/StatusChip.vue'
import { useAdminStore } from '@/stores/admin'

const store = useAdminStore()

interface UserFilterState {
  pageNum: number
  pageSize: number
  keyword: string
  status: Schema<'EnableStatus'> | null
}

const rows = ref<UserVo[]>([])
const total = ref(0)
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({ loading: loader.loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: rows.value.length > 0 }))
const q = reactive<UserFilterState>({ pageNum: 1, pageSize: 20, keyword: '', status: null })
const filters = useRouteQuerySync(q)
// 原因: 翻页与操作刷新沿用已提交筛选快照，避免未点查询的草稿生效
let applied: UserFilterState = { ...q }

const open = ref(false)
const det = ref<UserDetailVo | null>(null)
const busy = ref(false)

async function load(): Promise<void> {
  filters.sync()
  const page = await loader.run(() =>
    userPage({
      pageNum: q.pageNum,
      pageSize: q.pageSize,
      keyword: applied.keyword.trim() || undefined,
      status: applied.status ?? undefined
    })
  )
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

let editSeq = 0
async function openDetail(row: UserVo): Promise<void> {
  if (row.id == null) return
  const version = ++editSeq
  busy.value = true
  try {
    const result = await userDetail(row.id)
    if (version !== editSeq) return
    det.value = result
    open.value = true
  } finally {
    if (version === editSeq) busy.value = false
  }
}

async function toggle(row: UserVo): Promise<void> {
  if (row.id == null) return
  const next: Schema<'EnableStatus'> = row.status === 1 ? 0 : 1
  if (next === 0) {
    const ok = await ElMessageBox.confirm(
      `确定禁用用户「${row.nickname || row.username}」？禁用后该用户将无法使用账号。`, '禁用账号',
      { type: 'warning', confirmButtonText: '禁用', cancelButtonText: '取消' }
    ).then(() => true).catch(() => false)
    if (!ok) return
  }
  await userStatus(row.id, next)
  ElMessage.success(next === 1 ? '已恢复' : '已禁用')
  void load()
}

onMounted(() => { void load() })
</script>

<template>
  <div class="page">
    <div class="pc-card filter">
      <el-input @clear="search" v-model="q.keyword" placeholder="昵称 / 手机号 / 账号" clearable class="w220"
                :prefix-icon="Search" @keyup.enter="search" />
      <el-select v-if="!store.isClinicAdmin" @change="search" v-model="q.status" placeholder="全部状态" clearable class="w120">
        <el-option v-for="o in options(ACCOUNT_STATUS)" :key="o.value" :label="o.label" :value="o.value" />
      </el-select>
      <el-button @click="reset">重置</el-button>
      <el-button :loading="loader.loading.value" @click="search">查询</el-button>
      <div class="sp" />
    </div>

    <div class="pc-card pc-scroll-x" tabindex="0" role="region" aria-labelledby="admin-users-summary" :aria-busy="loader.loading.value">
      <div id="admin-users-summary" class="admin-list-summary">
        <b>宠物主人</b>
        <el-skeleton-item v-if="phase === 'initial'" class="sk sk-inline" aria-hidden="true" />
        <span v-else-if="phase !== 'failed'">共 {{ total }} 条</span>
      </div>
      <LoadFailure v-if="loader.refreshFailed.value" message="刷新失败，正在显示上次的结果" @retry="load" />
    <LoadFailure v-if="phase === 'failed'" @retry="load" />
      <div v-else :class="{ 'pc-refreshing': phase === 'refreshing' }">
        <el-table :data="rows" :empty-text="phase === 'empty' ? '没有符合条件的宠物主人' : ''">
          <template #empty>
            <div v-if="phase === 'initial'" class="sk-table" aria-hidden="true">
              <el-skeleton-item v-for="i in 6" :key="i" class="sk sk-table-row" />
            </div>
            <span v-else-if="phase === 'empty'">没有符合条件的宠物主人</span>
          </template>
        <el-table-column label="宠物主人" min-width="180">
          <template #default="{ row }">
            <div class="who">
              <el-avatar :size="32" :src="$imageUrl(row.avatar)">{{ (row.nickname || row.username)?.[0] }}</el-avatar>
              <div>
                <b>{{ row.nickname || '未设置昵称' }}</b>
                <div class="pc-muted">{{ row.username }}</div>
              </div>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="手机号" width="130" prop="phone" />
        <el-table-column v-if="!store.isClinicAdmin" label="性别" width="70">
          <template #default="{ row }">{{ text(USER_GENDER, row.gender) }}</template>
        </el-table-column>
        <el-table-column v-if="!store.isClinicAdmin" label="状态" width="86">
          <template #default="{ row }">
            <StatusChip :tone="tagType(ACCOUNT_STATUS, row.status)">{{ text(ACCOUNT_STATUS, row.status) }}</StatusChip>
          </template>
        </el-table-column>
        <el-table-column v-if="!store.isClinicAdmin" label="注册时间" width="120">
          <template #default="{ row }">{{ toDate(row.createTime) }}</template>
        </el-table-column>
        <el-table-column v-if="!store.isClinicAdmin" label="最近登录" width="150">
          <template #default="{ row }">{{ toDateTime(row.lastLoginTime) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" :loading="busy" @click="openDetail(row as UserVo)">详情</el-button>
            <el-button v-if="!store.isClinicAdmin" link :type="row.status === 1 ? 'danger' : 'success'" size="small" @click="toggle(row as UserVo)">
              {{ row.status === 1 ? '禁用' : '恢复' }}
            </el-button>
          </template>
        </el-table-column>
        </el-table>
      </div>
      <el-pagination v-if="phase !== 'failed' && total > q.pageSize" v-model:current-page="q.pageNum" :page-size="q.pageSize"
                     :total="total" layout="total, prev, pager, next" background small class="pager" @current-change="load" />
    </div>

    <el-drawer v-model="open" :title="`用户详情   ${det?.user?.nickname || det?.user?.username || ''}`" size="min(620px, 100vw)">
      <template v-if="det">
        <el-descriptions :column="2" border size="small" class="blk">
          <el-descriptions-item label="账号">{{ det.user.username }}</el-descriptions-item>
          <el-descriptions-item label="昵称">{{ det.user.nickname || '—' }}</el-descriptions-item>
          <el-descriptions-item label="手机号">{{ det.user.phone || '—' }}</el-descriptions-item>
          <el-descriptions-item v-if="!store.isClinicAdmin" label="邮箱">{{ det.user.email || '—' }}</el-descriptions-item>
          <el-descriptions-item v-if="!store.isClinicAdmin" label="状态">
            <StatusChip :tone="tagType(ACCOUNT_STATUS, det.user.status)">{{ text(ACCOUNT_STATUS, det.user.status) }}</StatusChip>
          </el-descriptions-item>
          <el-descriptions-item v-if="!store.isClinicAdmin" label="注册时间">{{ toDateTime(det.user.createTime) }}</el-descriptions-item>
        </el-descriptions>

        <h2 class="blk">宠物档案（{{ det.pets.length }}）</h2>
        <el-table :data="det.pets" size="small" empty-text="还没有宠物档案">
          <el-table-column label="名称" min-width="90" prop="name" />
          <el-table-column label="物种 / 品种" min-width="120">
            <template #default="{ row }">
              {{ row.species }}<span v-if="row.breed" class="pc-muted"> / {{ row.breed }}</span>
            </template>
          </el-table-column>
          <el-table-column label="性别" width="60">
            <template #default="{ row }">{{ text(PET_GENDER, row.gender) }}</template>
          </el-table-column>
          <el-table-column label="月龄" width="64">
            <template #default="{ row }">{{ row.ageMonth ?? '—' }}</template>
          </el-table-column>
        </el-table>

        <h2 class="blk">预约记录（最近 {{ det.appointments.length }} 条）</h2>
        <el-table :data="det.appointments" size="small" empty-text="还没有预约记录">
          <el-table-column label="详情" width="72">
            <template #default="{ row }"><router-link :to="'/admin/appointment/' + row.id">查看</router-link></template>
          </el-table-column>
          <el-table-column label="就诊日期" width="100">
            <template #default="{ row }">{{ toDate(row.appointmentDate) }}</template>
          </el-table-column>
          <el-table-column label="时段" width="60">
            <template #default="{ row }">{{ text(PERIOD, row.period) }}</template>
          </el-table-column>
          <el-table-column label="医生" min-width="80" prop="doctorName" />
          <el-table-column label="金额" width="86">
            <template #default="{ row }">{{ money(row.amount) }}</template>
          </el-table-column>
          <el-table-column label="状态" width="86">
            <template #default="{ row }">
              <StatusChip :tone="tagType(APPT_STATUS, row.status)">{{ text(APPT_STATUS, row.status) }}</StatusChip>
            </template>
          </el-table-column>
        </el-table>
      </template>
    </el-drawer>
  </div>
</template>

<style scoped>
.sp { flex: 1; }
.w120 { width: 120px; }
.w220 { width: 220px; }
.who { display: flex; align-items: center; gap: 8px; }
.who b { font-size: 14px; }
.who .pc-muted { font-size: 12px; }
.blk { margin: 0 0 8px; }
h2.blk { margin-top: 18px; font-size: 14px; }
:deep(.el-table__empty-text:has(.sk-table)) { width: 100%; padding: 0 12px; line-height: normal; }
</style>
