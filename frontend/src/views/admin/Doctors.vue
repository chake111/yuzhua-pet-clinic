<script setup lang="ts">
import { useAdminStore } from '@/stores/admin'
import { catalogClinics } from '@/api/catalog'
import ImageUpload from '@/components/ImageUpload.vue'
const avatarBusy = ref(false)
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useRouteQuerySync } from '@/composables/useRouteQuerySync'
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import type { DepartmentVo, DoctorVo, Schema } from '@/api/types'
import { ElMessageBox } from '@/utils/messageBox'
import {
  visitFollowUps, schedulePage, createDoctor, departmentList, doctorDetail, doctorPage, refreshDoctorStats, removeDoctor, toggleDoctor, updateDoctor
} from '@/api/admin'
import { ONLINE, WORK_STATUS, options, tagType, text } from '@/utils/dict'
import { money, toDate, today } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import { hiddenColumns } from '@/utils/tableDensity'
import LoadFailure from '@/components/LoadFailure.vue'
import StatusChip from '@/components/StatusChip.vue'

interface DoctorFilterState {
  pageNum: number
  pageSize: number
  keyword: string
  departmentId: number | null
  status: Schema<'EnableStatus'> | null
  sort: string
}

const admin = useAdminStore()
const branches = ref<Schema<'Clinic'>[]>([])
interface DoctorDraft {
  clinicId?: number
  name: string
  gender: number
  phone: string
  avatar: string
  title: string
  departmentId: number | undefined
  specialty: string
  introduction: string
  workYears: number
  consultationFee: number
  sort: number
  createTime?: string
}

const blank = (): DoctorDraft => ({
  name: '', gender: 1, phone: '', avatar: '', title: '主治医师', departmentId: undefined,
  specialty: '', introduction: '', workYears: 3, consultationFee: 30, sort: 99
})

type DepartmentOption = DepartmentVo & { id: number }

const rows = ref<DoctorVo[]>([])
const total = ref(0)
const loader = createViewLoader(true)
const { loading } = loader
const phase = computed(() => resolveViewPhase({ loading: loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: rows.value.length > 0 }))
const depts = ref<DepartmentOption[]>([])
const q = reactive<DoctorFilterState>({ pageNum: 1, pageSize: 20, keyword: '', departmentId: null, status: null, sort: '' })
const filters = useRouteQuerySync(q)
// 原因: 翻页与操作刷新沿用已提交筛选快照，避免未点查询的草稿生效
let applied: DoctorFilterState = { ...q }

const open = ref(false)
const editing = ref<DoctorVo | null>(null)
const busy = ref(false)
const form = ref<DoctorDraft>(blank())

const specialtyTags = ref<string[]>([])

async function load(): Promise<void> {
  filters.sync()
  const page = await loader.run(() => doctorPage({
    pageNum: q.pageNum,
    pageSize: q.pageSize,
    keyword: applied.keyword.trim() || undefined,
    departmentId: applied.departmentId ?? undefined,
    status: applied.status ?? undefined,
    sort: applied.sort || undefined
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

function openCreate(): void {
  editing.value = null
  form.value = { ...blank(), departmentId: depts.value[0]?.id,
    clinicId: admin.user?.clinicId ?? (branches.value.length === 1 ? branches.value[0]?.id : undefined) }
  specialtyTags.value = []
  open.value = true
}

let editSeq = 0

function toDoctorDraft(detail: Schema<'AdminDoctorDetailVo'>): DoctorDraft {
  const defaults = blank()
  return {
    name: detail.name ?? defaults.name,
    gender: detail.gender ?? defaults.gender,
    phone: detail.phone ?? defaults.phone,
    avatar: detail.avatar ?? defaults.avatar,
    title: detail.title ?? defaults.title,
    departmentId: detail.departmentId ?? defaults.departmentId,
    specialty: detail.specialty ?? defaults.specialty,
    introduction: detail.introduction ?? defaults.introduction,
    workYears: detail.workYears ?? defaults.workYears,
    consultationFee: detail.consultationFee ?? defaults.consultationFee,
    sort: detail.sort ?? defaults.sort,
    createTime: detail.createTime
  }
}

async function openEdit(row: DoctorVo): Promise<void> {
  if (row.id == null) return
  const seq = ++editSeq
  let detail: Schema<'AdminDoctorDetailVo'>
  try {
    // 原因: 列表行 DoctorVo 手机号已脱敏，编辑前须拉取详情防止保存时把手机号覆写成空
    detail = await doctorDetail(row.id)
  } catch {
    // 原因: 请求失败不打开空白可提交表单，避免误覆写医生档案
    return
  }
  // 原因: 防止快速切换医生时旧异步响应覆盖当前编辑对象
  if (seq !== editSeq) return
  editing.value = row
  form.value = toDoctorDraft(detail)
  specialtyTags.value = (detail.specialty || '').split(',').filter(Boolean)
  open.value = true
}

async function submit(): Promise<void> {
  if (avatarBusy.value) return
  if (!form.value.name.trim()) {
    ElMessage.warning('请填写医生姓名')
    return
  }
  if (!form.value.departmentId) {
    ElMessage.warning('请选择所属科室')
    return
  }
  if (!editing.value && !form.value.clinicId) {
    ElMessage.warning('请选择所属院区')
    return
  }
  const payload: Schema<'DoctorForm'> = {
    clinicId: form.value.clinicId,
    name: form.value.name.trim(),
    gender: form.value.gender,
    phone: form.value.phone,
    avatar: form.value.avatar,
    title: form.value.title,
    departmentId: form.value.departmentId,
    specialty: specialtyTags.value.join(','),
    introduction: form.value.introduction,
    workYears: form.value.workYears,
    consultationFee: form.value.consultationFee,
    sort: form.value.sort
  }
  busy.value = true
  try {
    if (editing.value?.id != null) await updateDoctor(editing.value.id, payload)
    else await createDoctor(payload)
    ElMessage.success(editing.value ? '已保存' : '档案已保存，请分配本院接诊账号后再出诊')
    open.value = false
    void load()
  } finally {
    busy.value = false
  }
}

async function toggle(row: DoctorVo): Promise<void> {
  if (row.id == null) return
  const next: Schema<'EnableStatus'> = row.status === 1 ? 0 : 1
  if (next === 0) {
    const [visits, slots] = await Promise.all([
      visitFollowUps({ doctorId: row.id, pageSize: 100 }),
      schedulePage({ doctorId: row.id, start: today(), ascending: true, status: 1, pageSize: 100 })
    ])
    const message = [
      '停诊会暂停医生登录和接诊。请先安排交接，停诊后从预约订单的「停诊处理」联系宠主或取消退款。',
      '今日起开放排班 ' + slots.total + ' 场',
      ...slots.records.map(s => '#' + s.id + ' ' + s.workDate + ' ' + s.startTime + '–' + s.endTime),
      '待诊和接诊中 ' + visits.total + ' 单',
      ...visits.records.map(v => v.orderNo + ' · ' + v.visitDate + ' · ' + (v.status === 1 ? '接诊中' : v.checkedIn ? '已报到' : '未报到'))
    ]
    if (slots.total > 100 || visits.total > 100) message.push('各列前 100 条，请在排班和订单页筛选该医生查看全部。')
    const ok = await ElMessageBox.confirm(message.join('\n'), '确认停诊 · ' + row.name, {
      type: 'warning', confirmButtonText: '确认停诊', cancelButtonText: '返回交接', customClass: 'doctor-stop-preview'
    }).then(() => true).catch(() => false)
    if (!ok) return
  }
  await toggleDoctor(row.id, next)
  ElMessage.success(next === 1 ? '已恢复出诊' : '已停诊，请到预约订单查看停诊处理')
  void load()
}

async function refresh(row: DoctorVo): Promise<void> {
  if (row.id == null) return
  await refreshDoctorStats(row.id)
  ElMessage.success('统计已重算')
  void load()
}

async function del(row: DoctorVo): Promise<void> {
  if (row.id == null) return
  const ok = await ElMessageBox.confirm(
    `删除「${row.name}」？有关联排班、业务记录或后台账号时，请使用停诊保留档案。`, '删除医生',
    { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
  ).then(() => true).catch(() => false)
  if (!ok) return
  await removeDoctor(row.id)
  ElMessage.success('已删除')
  void load()
}

// 原因: 侧栏自动折叠使可用宽与视口非单调，必须按容器实测宽度计算隐列（见 tableDensity.ts）
const tableCard = ref<HTMLElement | null>(null)
const cardWidth = ref(0)
const hidden = computed(() => hiddenColumns(cardWidth.value))
// 原因: 低于最窄档 450px 时取消固定操作列改整表横滚，避免固定列盖住左侧状态列
const pinActions = computed(() => cardWidth.value >= 450)
let observer: ResizeObserver | null = null

function bindTableObserver(el: HTMLElement | null): void {
  observer?.disconnect()
  if (!el) return
  // 原因: 挂载即同步测量一次内容宽度，防止首帧按 0 宽渲染再跳变造成闪烁
  const style = getComputedStyle(el)
  cardWidth.value = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  observer?.observe(el)
}

watch(tableCard, (el) => {
  if (observer) bindTableObserver(el)
})

onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    if (entry) cardWidth.value = entry.contentRect.width
  })
  bindTableObserver(tableCard.value)
  void catalogClinics().then(rows => {
    branches.value = (rows ?? []).filter(branch => branch.status === 1)
  }).catch(() => ElMessage.warning('院区加载失败，请刷新重试'))
  void departmentList()
    .then((r) => { depts.value = (r || []).filter((d): d is DepartmentOption => d.id != null) })
    .catch(() => {})
  void load()
})

onBeforeUnmount(() => observer?.disconnect())
const closeOpen = useDialogDirtyGuard(open, () => [editing.value?.id, form.value])
</script>

<template>
  <div class="page">
    <div class="pc-card filter">
      <el-input @clear="search" v-model="q.keyword" placeholder="姓名 / 擅长 / 职称" clearable class="w200" :prefix-icon="Search"
                @keyup.enter="search" />
      <el-select @change="search" v-model="q.departmentId" placeholder="全部科室" clearable class="w140">
        <el-option v-for="d in depts" :key="d.id" :label="d.name" :value="d.id" />
      </el-select>
      <el-select @change="search" v-model="q.status" placeholder="全部状态" clearable class="w120">
        <el-option v-for="o in options(WORK_STATUS)" :key="o.value" :label="o.label" :value="o.value" />
      </el-select>
      <el-select @change="search" v-model="q.sort" placeholder="默认序" clearable class="w120">
        <el-option label="评分优先" value="rating" />
        <el-option label="接诊量优先" value="appointment" />
      </el-select>
      <el-button @click="reset">重置</el-button>
      <el-button :loading="loading" @click="search">查询</el-button>
      <div class="sp" />
      <el-button type="primary" @click="openCreate">新增医生</el-button>
    </div>

    <LoadFailure v-if="loader.refreshFailed.value" message="刷新失败，正在显示上次的结果" @retry="load" />
    <LoadFailure v-if="phase === 'failed'" @retry="load" />

    <div v-else ref="tableCard" class="pc-card pc-scroll-x" tabindex="0" role="region" aria-labelledby="admin-doctors-summary" :aria-busy="loading">
      <div id="admin-doctors-summary" class="admin-list-summary"><b>医生档案</b><el-skeleton-item v-if="phase === 'initial'" class="sk sk-inline" aria-hidden="true" /><span v-else>共 {{ total }} 条</span></div>
      <el-table :data="rows" :class="{ 'pc-refreshing': phase === 'refreshing' }">
        <template #empty>
          <div v-if="phase === 'initial'" class="sk-table" aria-hidden="true"><div v-for="i in 7" :key="i" class="sk-table-row"><el-skeleton-item v-for="c in 4" :key="c" class="sk sk-line" /></div></div>
          <span v-else-if="phase === 'empty'">没有符合条件的医生</span>
        </template>
        <el-table-column label="医生" min-width="160">
          <template #default="{ row }">
            <div class="who">
              <el-avatar :size="32" :src="$imageUrl(row.avatar)">{{ row.name?.[0] }}</el-avatar>
              <div>
                <b>{{ row.name }}</b>
                <div class="pc-muted">{{ row.title }}</div>
              </div>
            </div>
          </template>
        </el-table-column>
        <el-table-column v-if="!hidden.has('department')" label="科室" min-width="96" prop="departmentName" />
        <el-table-column v-if="!hidden.has('specialty')" label="擅长" min-width="168">
          <template #default="{ row }">
            <div class="sp-tags">
              <StatusChip v-for="t in (row.specialty || '').split(',').filter(Boolean)" :key="t" tone="plain">{{ t }}</StatusChip>
              <span v-if="!row.specialty" class="pc-muted">—</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column v-if="!hidden.has('experience')" label="经验" width="72">
          <template #default="{ row }">{{ row.workYears || 0 }} 年</template>
        </el-table-column>
        <el-table-column v-if="!hidden.has('fee')" label="问诊费" width="86">
          <template #default="{ row }">{{ money(row.consultationFee) }}</template>
        </el-table-column>
        <el-table-column v-if="!hidden.has('rating')" label="评分" width="92">
          <template #default="{ row }">
            <template v-if="row.reviewCount">
              <span class="sc">{{ Number(row.rating).toFixed(1) }}</span>
              <span class="pc-muted">({{ row.reviewCount }})</span>
            </template>
            <span v-else class="pc-muted">暂无评价</span>
          </template>
        </el-table-column>
        <el-table-column v-if="!hidden.has('appointments')" label="接诊" width="72" prop="appointmentCount" />
        <el-table-column v-if="!hidden.has('online')" label="在线" width="76">
          <template #default="{ row }">
            <StatusChip :tone="row.onlineStatus === 1 ? 'success' : 'terminated'">
              {{ text(ONLINE, row.onlineStatus) }}
            </StatusChip>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="80">
          <template #default="{ row }">
            <StatusChip :tone="tagType(WORK_STATUS, row.status)">{{ text(WORK_STATUS, row.status) }}</StatusChip>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="210" :fixed="pinActions ? 'right' : false">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openEdit(row as DoctorVo)">编辑</el-button>
            <el-button link size="small" @click="toggle(row as DoctorVo)">
              {{ row.status === 1 ? '停诊' : '出诊' }}
            </el-button>
            <el-button link size="small" @click="refresh(row as DoctorVo)">更新统计</el-button>
            <el-button link type="danger" size="small" @click="del(row as DoctorVo)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination v-if="total > q.pageSize" v-model:current-page="q.pageNum" :page-size="q.pageSize"
                     :total="total" layout="total, prev, pager, next" background small class="pager" @current-change="load" />
    </div>

    <el-dialog :close-on-click-modal="false" v-model="open" :before-close="closeOpen" :title="editing ? `编辑   ${editing.name}` : '新增医生'" width="min(620px, 96vw)" top="5vh">
      <el-form :model="form" label-width="86px">
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12"><el-form-item label="姓名" required><el-input v-model="form.name" maxlength="20" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item v-if="!editing && !admin.user?.clinicId" label="所属院区" required>
              <el-select v-model="form.clinicId" placeholder="选择医生出诊院区" class="full">
                <el-option v-for="item in branches" :key="item.id" :value="item.id" :label="item.name" />
              </el-select>
            </el-form-item>
            <el-form-item label="所属科室" required>
              <el-select v-model="form.departmentId" class="full">
                <el-option v-for="d in depts" :key="d.id" :label="d.name" :value="d.id" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12"><el-form-item label="职称"><el-input v-model="form.title" maxlength="20" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12"><el-form-item label="从业年限"><el-input-number v-model="form.workYears" :min="0" :max="60" class="full" controls-position="right" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12"><el-form-item label="问诊费"><el-input-number v-model="form.consultationFee" :min="0" :max="9999" :precision="2" class="full" controls-position="right" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item label="性别">
              <el-radio-group v-model="form.gender"><el-radio :value="1">男</el-radio><el-radio :value="2">女</el-radio></el-radio-group>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12"><el-form-item label="联系电话"><el-input v-model="form.phone" maxlength="11" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12"><el-form-item label="排序"><el-input-number v-model="form.sort" :min="0" :max="999" class="full" controls-position="right" /></el-form-item></el-col>
          <el-col v-if="!editing" :span="24">新档案默认停诊，分配本院接诊账号后可在列表中启用。</el-col>
        </el-row>
        <el-form-item label="擅长领域">
          <el-select v-model="specialtyTags" multiple filterable allow-create default-first-option
                     placeholder="输入后回车添加，如 猫内科 / 皮肤病" class="full" />
        </el-form-item>
        <el-form-item label="头像"><ImageUpload purpose="DOCTOR" v-model="form.avatar" :max="1" kind="admin" @pending="avatarBusy = $event" /></el-form-item>
        <el-form-item label="简介"><el-input v-model="form.introduction" type="textarea" :rows="3" maxlength="500" show-word-limit /></el-form-item>
        <el-form-item v-if="editing && form.createTime" label="录入时间">
          <span class="pc-muted">{{ toDate(form.createTime) }}</span>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="closeOpen">取消</el-button>
        <el-button type="primary" :loading="busy" :disabled="avatarBusy" @click="submit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.sp { flex: 1; }
.w120 { width: 120px; }
.w140 { width: 140px; }
.w200 { width: 200px; }
.who { display: flex; align-items: center; gap: 8px; }
.who b { font-size: 14px; }
.who .pc-muted { font-size: 12px; }
.sp-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.sc { color: var(--color-warning); font-weight: 600; }
.full { width: 100%; }
:deep(.el-table__empty-text:has(.sk-table)) { width: 100%; padding: 0 12px; line-height: normal; }
</style>

<style>
.doctor-stop-preview .el-message-box__message {
  white-space: pre-line;
  max-height: 55vh;
  overflow-y: auto;
}
</style>
