<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { DoctorVo, ScheduleVo, Schema } from '@/api/types'
import { ElMessageBox } from '@/utils/messageBox'
import {
  batchSchedule, createSchedule, doctorPage, removeSchedule, resumeSchedule,
  schedulePage, stopSchedule, updateSchedule
} from '@/api/admin'
import { PERIOD, WORK_STATUS, options, tagType, text } from '@/utils/dict'
import { addClinicDays, clinicDateToLocalDate, clinicToday } from '@/utils/clinicTime'
import { dayLabel, toDate, today } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import {
  type SchedulePeriodItem,
  buildScheduleUpdatePayload,
  computeMinTotalNum,
  getPeriodDefaultTimes,
  getPeriodError,
  getPeriodRange,
  isCreateStatusOptionDisabled,
  isDoctorStoppedForSchedule,
  isPeriodOptionDisabled,
  isScheduleSlotDisabled,
  nextAvailablePeriod,
  samePeriodTime,
  validateBatchTemplates
} from '@/domain/scheduleFormRules'
import LoadFailure from '@/components/LoadFailure.vue'
import StatusChip from '@/components/StatusChip.vue'

type DoctorOption = DoctorVo & { id: number }

interface ScheduleFilterState {
  pageNum: number
  pageSize: number
  doctorId: number | null
  status: Schema<'EnableStatus'> | null
}

interface ScheduleDraft {
  doctorId: number | null
  workDate: string
  period: Schema<'SchedulePeriod'>
  startTime: string
  endTime: string
  totalNum: number
  status: Schema<'EnableStatus'>
}

interface BatchDraft {
  doctorId: number | null
  startDate: string
  endDate: string
  weekDays: number[]
  overrideTotalNum: number | null
  periods: Schema<'PeriodTemplate'>[]
}

const rows = ref<ScheduleVo[]>([])
const total = ref(0)
const loader = createViewLoader(true)
const { loading } = loader
const phase = computed(() => resolveViewPhase({ loading: loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: rows.value.length > 0 }))
const doctors = ref<DoctorOption[]>([])
const range = ref<string[]>([])
const shortcuts = [
  { text: '今天', value: (): [Date, Date] => { const d = clinicDateToLocalDate(clinicToday()); return [d, d] } },
  { text: '未来 7 天', value: (): [Date, Date] => { const t = clinicToday(); return [clinicDateToLocalDate(t), clinicDateToLocalDate(addClinicDays(t, 6))] } }
]

const q = reactive<ScheduleFilterState>({ pageNum: 1, pageSize: 20, doctorId: null, status: null })
// 原因: 翻页与操作刷新沿用已提交筛选快照，避免未点查询的草稿生效
let applied: ScheduleFilterState = { ...q }
let appliedRange: string[] = []

const editOpen = ref(false)
const batchOpen = ref(false)
const editing = ref<ScheduleVo | null>(null)
const busy = ref(false)

// 原因: 新建时带入 form.status，编辑态停诊/恢复只走列表行专用接口，避免陈旧弹窗覆盖状态
const blank = (): ScheduleDraft => ({ doctorId: null, workDate: today(), period: 1, startTime: '08:30:00', endTime: '12:00:00', totalNum: 20, status: 1 })
const form = reactive<ScheduleDraft>(blank())

// 原因: refNum>0 表示已有预约引用过该排班，前端置灰仅作提示，实际归属冻结由服务端强制校验
const frozen = computed(() => (editing.value?.refNum || 0) > 0)
const doctorStopped = computed(() => isDoctorStoppedForSchedule(form.doctorId, editing.value, doctors.value))

const blankBatch = (): BatchDraft => ({
  doctorId: null, startDate: today(), endDate: '', weekDays: [1, 2, 3, 4, 5],
  overrideTotalNum: null, periods: [{ period: 1, startTime: '08:30:00', endTime: '12:00:00', totalNum: 20 }]
})
const batch = reactive<BatchDraft>(blankBatch())

const periodRange = (v: number) => getPeriodRange(v)
const periodError = (p: SchedulePeriodItem): string => getPeriodError(p, text(PERIOD, p.period))
const periodTime = (v: number) => getPeriodDefaultTimes(v)

async function load(): Promise<void> {
  const page = await loader.run(() => schedulePage({
    pageNum: q.pageNum,
    pageSize: q.pageSize,
    doctorId: applied.doctorId ?? undefined,
    status: applied.status ?? undefined,
    start: appliedRange[0] || undefined,
    end: appliedRange[1] || undefined
  }))
  if (!page) return
  rows.value = page.records
  total.value = page.total
}

function search(): void {
  applied = { ...q }
  appliedRange = [...(range.value || [])]
  q.pageNum = 1
  void load()
}

function openCreate(): void {
  editing.value = null
  Object.assign(form, blank(), { doctorId: q.doctorId || doctors.value[0]?.id || null })
  editOpen.value = true
}

function openEdit(row: ScheduleVo): void {
  editing.value = row
  // 原因: 编辑不回填也不修改 status，停诊状态由列表行专用接口控制
  Object.assign(form, {
    doctorId: row.doctorId ?? null,
    workDate: row.workDate ?? today(),
    period: row.period ?? 1,
    startTime: row.startTime ?? '08:30:00',
    endTime: row.endTime ?? '12:00:00',
    totalNum: row.totalNum ?? 20
  })
  editOpen.value = true
}

function onPeriod(v: Schema<'SchedulePeriod'>): void {
  const [s, e] = getPeriodDefaultTimes(v)
  if (s && e) {
    form.startTime = s
    form.endTime = e
  }
}

async function submit(): Promise<void> {
  if (!form.doctorId) {
    ElMessage.warning('请选择医生')
    return
  }
  if (!form.workDate) {
    ElMessage.warning('请选择排班日期')
    return
  }
  if (!(form.startTime < form.endTime)) {
    ElMessage.warning('结束时间必须晚于开始时间')
    return
  }
  if (!editing.value || !samePeriodTime(form, editing.value)) {
    const error = periodError(form)
    if (error) {
      ElMessage.warning(error)
      return
    }
  }
  busy.value = true
  try {
    const base = buildScheduleUpdatePayload(form)
    const payload = { ...base, doctorId: form.doctorId, period: form.period }
    if (editing.value?.id != null) await updateSchedule(editing.value.id, payload)
    else await createSchedule({ ...payload, status: form.status })
    ElMessage.success('已保存')
    editOpen.value = false
    void load()
  } finally {
    busy.value = false
  }
}

async function submitBatch(): Promise<void> {
  const error = validateBatchTemplates(batch, (p) => text(PERIOD, p))
  if (error) {
    ElMessage.warning(error)
    return
  }
  if (!batch.doctorId) return
  busy.value = true
  try {
    const r = await batchSchedule({
      doctorId: batch.doctorId,
      startDate: batch.startDate,
      endDate: batch.endDate,
      weekDays: [...batch.weekDays],
      overrideTotalNum: batch.overrideTotalNum || undefined,
      periods: batch.periods.map((p) => ({ ...p }))
    })
    ElMessage.success(`新增 ${r.created} 个时段，跳过重复 ${r.skipped} 个`)
    batchOpen.value = false
    void load()
  } finally {
    busy.value = false
  }
}

function addPeriod(): void {
  const next = nextAvailablePeriod(batch.periods)
  if (!next) return
  const [s, e] = getPeriodDefaultTimes(next)
  if (!s || !e) return
  batch.periods.push({ period: next as Schema<'SchedulePeriod'>, startTime: s, endTime: e, totalNum: 20 })
}

async function toggleStop(row: ScheduleVo): Promise<void> {
  if (row.id == null) return
  if (row.status === 1) {
    await stopSchedule(row.id)
    ElMessage.success('已停诊，已成交的预约不受影响')
  } else {
    await resumeSchedule(row.id)
    ElMessage.success('排班状态已更新')
  }
  void load()
}

async function del(row: ScheduleVo): Promise<void> {
  if (row.id == null) return
  const refs = row.refNum ?? 0
  const ok = await ElMessageBox.confirm(
    `删除 ${toDate(row.workDate)} ${text(PERIOD, row.period)} 的排班？`
    + (refs > 0
      ? `该时段已有 ${refs} 条预约记录，无法删除，可改为停诊。`
      : '已有预约记录的时段无法删除，可改为停诊。'),
    '删除排班', { type: 'warning', confirmButtonText: '确认删除', cancelButtonText: '取消' }
  ).then(() => true).catch(() => false)
  if (!ok) return
  await removeSchedule(row.id)
  ElMessage.success('已删除')
  void load()
}

onMounted(() => {
  void doctorPage({ pageNum: 1, pageSize: 100 })
    .then((p) => { doctors.value = p.records.filter((d): d is DoctorOption => d.id != null) })
    .catch(() => {})
  void load()
})
</script>

<template>
  <div class="page">
    <div class="pc-card filter">
      <el-select v-model="q.doctorId" placeholder="全部医生" clearable filterable class="w150">
        <el-option v-for="d in doctors" :key="d.id" :label="`${d.name}（${d.departmentName}）`" :value="d.id" />
      </el-select>
      <el-select v-model="q.status" placeholder="全部状态" clearable class="w120">
        <el-option v-for="o in options(WORK_STATUS)" :key="o.value" :label="o.label" :value="o.value" />
      </el-select>
      <el-date-picker v-model="range" :shortcuts="shortcuts" type="daterange" value-format="YYYY-MM-DD" clearable
                      start-placeholder="排班开始日期" end-placeholder="排班结束日期" class="w250" />
      <el-button :loading="loading" @click="search">查询</el-button>
      <div class="sp" />
      <el-button @click="batchOpen = true; Object.assign(batch, blankBatch(), { doctorId: q.doctorId || doctors[0]?.id || null })">
        批量排班
      </el-button>
      <el-button type="primary" @click="openCreate">新建时段</el-button>
    </div>

    <LoadFailure v-if="phase === 'failed'" @retry="load" />

    <div v-else class="pc-card pc-scroll-x" tabindex="0" role="region" aria-labelledby="admin-schedules-summary" :aria-busy="loading">
      <div id="admin-schedules-summary" class="admin-list-summary"><b>排班时段</b><span v-if="phase === 'initial'" class="sk sk-inline" aria-hidden="true" /><span v-else>共 {{ total }} 个</span></div>
      <el-table :data="rows" :class="{ 'pc-refreshing': phase === 'refreshing' }">
        <template #empty>
          <div v-if="phase === 'initial'" class="sk-table" aria-hidden="true"><div v-for="i in 7" :key="i" class="sk-table-row"><span v-for="c in 4" :key="c" class="sk sk-line" /></div></div>
          <span v-else-if="phase === 'empty'">该区间还没有排班</span>
        </template>
        <el-table-column label="医生" min-width="120">
          <template #default="{ row }"><div class="schedule-stack"><b>{{ row.doctorName }}</b><span class="pc-muted">{{ row.doctorTitle }}</span></div></template>
        </el-table-column>
        <el-table-column label="科室" min-width="100" prop="departmentName" />
        <el-table-column label="就诊日期" min-width="180">
          <template #default="{ row }">{{ toDate(row.workDate) }} <span class="pc-muted">{{ dayLabel(row.workDate) }}</span></template>
        </el-table-column>
        <el-table-column label="时段" min-width="150">
          <template #default="{ row }">{{ text(PERIOD, row.period) }} {{ row.startTime?.slice(0, 5) }}-{{ row.endTime?.slice(0, 5) }}</template>
        </el-table-column>
        <el-table-column label="号源" min-width="150">
          <template #default="{ row }">
            <span>剩余 <b>{{ row.remainNum }}</b> / {{ row.totalNum }}</span>
          </template>
        </el-table-column>
        <el-table-column label="问诊费" width="92">
          <template #default="{ row }">¥ {{ row.consultationFee }}</template>
        </el-table-column>
        <el-table-column label="状态" width="92">
          <template #default="{ row }">
            <StatusChip :tone="tagType(WORK_STATUS, row.status)">{{ text(WORK_STATUS, row.status) }}</StatusChip>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="180" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openEdit(row as ScheduleVo)">调整</el-button>
            <el-button link :type="row.status === 1 ? 'warning' : 'success'" size="small"
                       :disabled="isScheduleSlotDisabled(row)"
                       :title="isScheduleSlotDisabled(row) ? '请先恢复医生出诊' : ''" @click="toggleStop(row as ScheduleVo)">
              {{ row.status === 1 ? '停诊' : '恢复' }}
            </el-button>
            <el-button link type="danger" size="small" @click="del(row as ScheduleVo)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination v-if="total > q.pageSize" v-model:current-page="q.pageNum" :page-size="q.pageSize"
                     :total="total" layout="total, prev, pager, next" background small class="pager" @current-change="load" />
    </div>

    <el-dialog v-model="editOpen" :title="editing ? '调整排班' : '新建时段'" width="480px">
      <el-form :model="form" label-width="86px">
        <h2 class="form-section">医生与就诊安排</h2>
        <el-form-item label="医生" required>
          <el-select v-model="form.doctorId" filterable :disabled="frozen" class="full">
            <el-option v-for="d in doctors" :key="d.id" :label="`${d.name}（${d.departmentName}）`" :value="d.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="日期" required>
          <el-date-picker v-model="form.workDate" type="date" value-format="YYYY-MM-DD" :disabled="frozen" class="full" />
        </el-form-item>
        <el-form-item label="时段" required>
          <el-select v-model="form.period" :disabled="frozen" class="full" @change="onPeriod">
            <el-option v-for="o in options(PERIOD)" :key="o.value" :label="o.label" :value="o.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="起止时间" required>
          <div class="two">
            <el-time-select v-model="form.startTime" :start="periodRange(form.period)[0]" :end="periodRange(form.period)[1]"
                            :max-time="periodRange(form.period)[1]" step="00:30" format="HH:mm:ss" placeholder="开始"
                            :disabled="frozen" />
            <el-time-select v-model="form.endTime" :start="periodRange(form.period)[0]" :end="periodRange(form.period)[1]"
                            :min-time="form.startTime || periodRange(form.period)[0]" step="00:30" format="HH:mm:ss" placeholder="结束"
                            :disabled="frozen" />
          </div>
          <span v-if="frozen" class="pc-muted tip">
            已有 {{ editing?.refNum }} 条预约记录（含已取消），仅可调整号源总数。更换时间请新建时段。
          </span>
        </el-form-item>
        <h2 class="form-section">号源设置</h2>
        <el-form-item label="号源总数" required>
          <el-input-number v-model="form.totalNum" :min="computeMinTotalNum(editing)" :max="200" />
        </el-form-item>
        <!-- 原因: 编辑弹窗不提供状态开关，停诊与恢复须走列表行的 /stop 与 /resume 接口 -->
        <el-form-item v-if="!editing" label="状态">
          <el-radio-group v-model="form.status">
            <el-radio v-for="o in options(WORK_STATUS)" :key="o.value" :value="o.value"
                      :disabled="isCreateStatusOptionDisabled(o.value, doctorStopped)">{{ o.label }}</el-radio>
          </el-radio-group>
          <span v-if="doctorStopped" class="pc-muted">医生已停诊，恢复排班前请先恢复医生出诊</span>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editOpen = false">取消</el-button>
        <el-button type="primary" :loading="busy" @click="submit">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="batchOpen" title="批量排班" width="620px" top="6vh">
      <el-form :model="batch" label-width="100px">
        <el-form-item label="医生" required>
          <el-select v-model="batch.doctorId" filterable class="full">
            <el-option v-for="d in doctors" :key="d.id" :label="`${d.name}（${d.departmentName}）`" :value="d.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="排班日期" required>
          <div class="two">
            <el-date-picker v-model="batch.startDate" type="date" value-format="YYYY-MM-DD" placeholder="开始日期" />
            <el-date-picker v-model="batch.endDate" type="date" value-format="YYYY-MM-DD" placeholder="结束日期" />
          </div>
        </el-form-item>
        <el-form-item label="每周出诊日" required>
          <el-checkbox-group v-model="batch.weekDays">
            <el-checkbox v-for="(n, i) in ['周一', '周二', '周三', '周四', '周五', '周六', '周日']" :key="n" :value="i + 1">
              {{ n }}
            </el-checkbox>
          </el-checkbox-group>
        </el-form-item>
        <el-form-item label="出诊时段">
          <div class="tpl">
            <div v-for="(p, i) in batch.periods" :key="i" class="tpl-r">
              <el-select v-model="p.period" class="w90" @change="(v) => Object.assign(p, { startTime: periodTime(v)[0], endTime: periodTime(v)[1] })">
                <el-option v-for="o in options(PERIOD)" :key="o.value" :label="o.label" :value="o.value"
                           :disabled="isPeriodOptionDisabled(batch.periods, p, o.value)" />
              </el-select>
              <el-time-select v-model="p.startTime" :start="periodRange(p.period)[0]" :end="periodRange(p.period)[1]"
                              :max-time="periodRange(p.period)[1]" step="00:30" format="HH:mm:ss" placeholder="开始时间" class="w110" />
              <el-time-select v-model="p.endTime" :start="periodRange(p.period)[0]" :end="periodRange(p.period)[1]"
                              :min-time="p.startTime || periodRange(p.period)[0]" step="00:30" format="HH:mm:ss" placeholder="结束时间" class="w110" />
              <el-input-number v-model="p.totalNum" :min="1" :max="200" class="w120" controls-position="right" />
              <el-button link type="danger" :disabled="batch.periods.length === 1" @click="batch.periods.splice(i, 1)">删除</el-button>
            </div>
            <el-button link type="primary" :disabled="batch.periods.length >= 3" @click="addPeriod">+ 再加一个时段</el-button>
          </div>
        </el-form-item>
        <el-form-item label="统一号源数">
          <el-input-number v-model="batch.overrideTotalNum" :min="1" :max="200" placeholder="选填" controls-position="right" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="batchOpen = false">取消</el-button>
        <el-button type="primary" :loading="busy" @click="submitBatch">生成排班</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.sp { flex: 1; }
.w90 { width: 90px; }
.w110 { width: 110px; }
.w120 { width: 120px; }
.w150 { width: 150px; }
.w250 { width: 250px; }
.full { width: 100%; }
.two { display: flex; gap: 8px; width: 100%; }
.two :deep(.el-date-editor), .two :deep(.el-select) { flex: 1; width: auto; }
.tip { margin-left: 10px; font-size: 12px; }
.tpl { display: flex; flex-direction: column; gap: 8px; width: 100%; }
.tpl-r { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.form-section { margin: 0 0 18px; font-size: 14px; font-weight: 600; }
.schedule-stack { display: flex; flex-direction: column; align-items: flex-start; gap: 5px; }
.schedule-stack b { font-weight: 600; }
.schedule-stack .el-tag { height: auto; white-space: normal; }
:deep(.el-table__empty-text:has(.sk-table)) { width: 100%; padding: 0 12px; line-height: normal; }
</style>
