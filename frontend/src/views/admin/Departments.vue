<script setup lang="ts">
import { useTableColumns } from '@/composables/useTableColumns'
const { container, visible, pin } = useTableColumns([['科室', 130], ['操作', 170], ['状态', 90], ['编码', 110], ['说明', 240], ['创建', 110], ['排序', 80], ['图标', 70]])
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useRouteQuerySync } from '@/composables/useRouteQuerySync'
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { DepartmentVo, Schema } from '@/api/types'
import { ElMessageBox } from '@/utils/messageBox'
import {
  createDepartment, departmentPage, removeDepartment, toggleDepartment, updateDepartment
} from '@/api/admin'
import { ACCOUNT_STATUS, options, tagType, text } from '@/utils/dict'
import { toDate } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import LoadFailure from '@/components/LoadFailure.vue'
import StatusChip from '@/components/StatusChip.vue'
import DeptIcon from '@/components/DeptIcon.vue'
import { DEPT_ICONS } from '@/utils/deptIcons'

const rows = ref<DepartmentVo[]>([])
const total = ref(0)
const loader = createViewLoader(true)
const { loading } = loader
const phase = computed(() => resolveViewPhase({ loading: loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: rows.value.length > 0 }))
const q = reactive({ pageNum: 1, pageSize: 20, keyword: '' })
const filters = useRouteQuerySync(q)
function reset() {
  filters.reset()
  search()
}

function search() { q.pageNum = 1; void load() }

const open = ref(false)
const editing = ref<DepartmentVo | null>(null)
const busy = ref(false)
const blank = (): Schema<'DepartmentForm'> => ({ name: '', code: '', icon: 'stethoscope', description: '', sort: 99, status: 1 })
const form = ref<Schema<'DepartmentForm'>>(blank())

async function load(): Promise<void> {
  filters.sync()
  const page = await loader.run(() => departmentPage({ keyword: q.keyword.trim() || undefined, pageNum: q.pageNum, pageSize: q.pageSize }))
  if (!page) return
  rows.value = page.records
  total.value = page.total
}

function openCreate(): void {
  editing.value = null
  form.value = blank()
  open.value = true
}

function openEdit(row: DepartmentVo): void {
  editing.value = row
  form.value = {
    name: row.name ?? '',
    code: row.code ?? '',
    icon: row.icon ?? 'stethoscope',
    description: row.description ?? '',
    sort: row.sort ?? 99,
    status: row.status ?? 1
  }
  open.value = true
}

async function submit(): Promise<void> {
  if (!form.value.name?.trim()) {
    ElMessage.warning('请填写科室名称')
    return
  }
  if (!form.value.code?.trim()) {
    ElMessage.warning('请填写科室编码')
    return
  }
  busy.value = true
  try {
    if (editing.value?.id != null) await updateDepartment(editing.value.id, { ...form.value })
    else await createDepartment({ ...form.value })
    ElMessage.success('已保存')
    open.value = false
    void load()
  } finally {
    busy.value = false
  }
}

async function toggle(row: DepartmentVo): Promise<void> {
  if (row.id == null) return
  const next: Schema<'EnableStatus'> = row.status === 1 ? 0 : 1
  await toggleDepartment(row.id, next)
  ElMessage.success(next === 1 ? '已启用' : '已停用，用户端不再展示')
  void load()
}

async function del(row: DepartmentVo): Promise<void> {
  if (row.id == null) return
  const ok = await ElMessageBox.confirm(`确定删除科室「${row.name}」？有关联医生或历史业务时，请使用停用保留科室。`,
    '删除科室', { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' })
    .then(() => true).catch(() => false)
  if (!ok) return
  await removeDepartment(row.id)
  ElMessage.success('已删除')
  void load()
}

onMounted(() => { void load() })
const closeOpen = useDialogDirtyGuard(open, () => [editing.value?.id, form.value])
</script>

<template>
  <div class="page">
    <div class="pc-card filter">
      <el-input @clear="search" v-model="q.keyword" placeholder="科室关键词" clearable class="w220" @keyup.enter="search" />
      <el-button @click="reset">重置</el-button>
      <el-button @click="search">查询</el-button>
      <div class="sp" />
      <el-button :loading="loading" @click="load">刷新</el-button>
      <el-button type="primary" @click="openCreate">新增科室</el-button>
    </div>

    <LoadFailure v-if="loader.refreshFailed.value" message="刷新失败，正在显示上次的结果" @retry="load" />
    <LoadFailure v-if="phase === 'failed'" @retry="load" />

    <div v-else ref="container" class="pc-card pc-scroll-x" tabindex="0" role="region" aria-labelledby="admin-departments-summary" :aria-busy="loading">
      <div id="admin-departments-summary" class="admin-list-summary"><b>科室列表</b><el-skeleton-item v-if="phase === 'initial'" class="sk sk-inline" aria-hidden="true" /><span v-else>共 {{ total }} 条</span></div>
      <el-table :data="rows" :class="{ 'pc-refreshing': phase === 'refreshing' }">
        <template #empty>
          <div v-if="phase === 'initial'" class="sk-table" aria-hidden="true"><div v-for="i in 7" :key="i" class="sk-table-row"><el-skeleton-item v-for="c in 4" :key="c" class="sk sk-line" /></div></div>
          <span v-else-if="phase === 'empty'">还没有科室</span>
        </template>
        <el-table-column v-if="visible.has('图标')" label="图标" width="70">
          <template #default="{ row }">
            <span class="ico"><DeptIcon :name="row.icon" :size="24" /></span>
          </template>
        </el-table-column>
        <el-table-column label="科室" min-width="130">
          <template #default="{ row }"><b>{{ row.name }}</b></template>
        </el-table-column>
        <el-table-column v-if="visible.has('编码')" label="编码" min-width="110">
          <template #default="{ row }"><span class="code">{{ row.code }}</span></template>
        </el-table-column>
        <el-table-column v-if="visible.has('说明')" label="说明" min-width="240">
          <template #default="{ row }"><span class="pc-muted">{{ row.description || '—' }}</span></template>
        </el-table-column>
        <el-table-column v-if="visible.has('排序')" label="排序" width="80" prop="sort" />
        <el-table-column v-if="visible.has('状态')" label="状态" width="90">
          <template #default="{ row }">
            <StatusChip :tone="tagType(ACCOUNT_STATUS, row.status)">{{ text(ACCOUNT_STATUS, row.status) }}</StatusChip>
          </template>
        </el-table-column>
        <el-table-column v-if="visible.has('创建')" label="创建" width="110">
          <template #default="{ row }">{{ toDate(row.createTime) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="170" :fixed="pin ? 'right' : false" >
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openEdit(row as DepartmentVo)">编辑</el-button>
            <el-button link :type="row.status === 1 ? 'warning' : 'success'" size="small" @click="toggle(row as DepartmentVo)">
              {{ row.status === 1 ? '停用' : '启用' }}
            </el-button>
            <el-button link type="danger" size="small" @click="del(row as DepartmentVo)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination v-if="total > q.pageSize" v-model:current-page="q.pageNum" :page-size="q.pageSize"
                     :total="total" layout="total, prev, pager, next" background small class="pager" @current-change="load" />
    </div>

    <el-dialog :close-on-click-modal="false" v-model="open" :before-close="closeOpen" :title="editing ? `编辑   ${editing.name}` : '新增科室'" width="min(520px, 96vw)">
      <el-form :model="form" label-width="80px">
        <el-form-item label="名称" required><el-input v-model="form.name" maxlength="20" /></el-form-item>
        <el-form-item label="编码" required>
          <el-input v-model="form.code" maxlength="20" placeholder="如 NEIKE，全局唯一" />
        </el-form-item>
        <el-form-item label="图标">
          <div class="pick">
            <el-button v-for="e in DEPT_ICONS" :key="e.key" class="em pc-control"
                    :class="{ on: form.icon === e.key }" :aria-label="e.label" :aria-pressed="form.icon === e.key"
                    @click="form.icon = e.key">
              <DeptIcon :name="e.key" :size="28" />
              <span>{{ e.label }}</span>
            </el-button>
          </div>
        </el-form-item>
        <el-form-item label="说明"><el-input v-model="form.description" type="textarea" :rows="2" maxlength="120" show-word-limit /></el-form-item>
        <el-form-item label="排序"><el-input-number v-model="form.sort" :min="0" :max="999" controls-position="right" /></el-form-item>
        <el-form-item label="状态">
          <el-radio-group v-model="form.status">
            <el-radio v-for="o in options(ACCOUNT_STATUS)" :key="o.value" :value="o.value">{{ o.label }}</el-radio>
          </el-radio-group>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="closeOpen">取消</el-button>
        <el-button type="primary" :loading="busy" @click="submit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.sp { flex: 1; }
.ico { display: grid; place-items: center; }
.code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 13px; }
.pick { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.em {
  height: 62px; padding: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 5px; border: 1px solid var(--color-hairline); border-radius: var(--radius-sm);
  background: var(--color-canvas); color: var(--color-body); cursor: pointer;
  font-size: 11px; line-height: 1.2; white-space: nowrap;
}
.em span { color: var(--color-muted); }
.em.on { border-color: var(--color-ink); background: var(--color-surface-soft); color: var(--color-ink); }
.em.on span { color: var(--color-ink); }
:deep(.el-table__empty-text:has(.sk-table)) { width: 100%; padding: 0 12px; line-height: normal; }
</style>
