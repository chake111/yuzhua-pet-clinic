<script setup lang="ts">
import ImageUpload from '@/components/ImageUpload.vue'
const avatarBusy = ref(false)
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useRouteQuerySync } from '@/composables/useRouteQuerySync'
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import type { PetForm, PetVo } from '@/api/types'
import { ElMessageBox } from '@/utils/messageBox'
import { petPage, removePet, updatePet } from '@/api/admin'
import { DEWORM, PET_GENDER, SPECIES, VACCINE, options, tagType, text } from '@/utils/dict'
import { toDate } from '@/utils/format'
import { formatPetHealthSummary, hasRealAllergy } from '@/domain/allergy'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import LoadFailure from '@/components/LoadFailure.vue'
import StatusChip from '@/components/StatusChip.vue'
import { useAdminStore } from '@/stores/admin'

const store = useAdminStore()

interface PetFilterState {
  pageNum: number
  pageSize: number
  keyword: string
}

const rows = ref<PetVo[]>([])
const total = ref(0)
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({ loading: loader.loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: rows.value.length > 0 }))
const q = reactive<PetFilterState>({ pageNum: 1, pageSize: 20, keyword: '' })
const filters = useRouteQuerySync(q)
// 原因: 翻页与操作刷新沿用已提交筛选快照，避免未点查询的草稿生效
let applied: PetFilterState = { ...q }

const open = ref(false)
const editing = ref<PetVo | null>(null)
const busy = ref(false)
const blank = (): PetForm => ({ name: '', species: '' })
const form = ref<PetForm>(blank())

async function load(): Promise<void> {
  filters.sync()
  const page = await loader.run(() =>
    petPage({
      pageNum: q.pageNum,
      pageSize: q.pageSize,
      keyword: applied.keyword.trim() || undefined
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

function openEdit(row: PetVo): void {
  editing.value = row
  // 原因: 仅回填可编辑档案字段，避免将主人信息、id 与系统维护时间带入提交体
  form.value = {
    name: row.name ?? '',
    species: row.species ?? '',
    breed: row.breed,
    gender: row.gender,
    birthday: row.birthday ?? null,
    ageMonth: row.ageMonth,
    weight: row.weight ?? null,
    color: row.color,
    vaccineStatus: row.vaccineStatus,
    dewormFlag: row.dewormFlag,
    isNeutered: row.isNeutered,
    avatar: row.avatar,
    allergy: row.allergy,
    medicalHistory: row.medicalHistory,
    remark: row.remark
  }
  open.value = true
}

async function submit(): Promise<void> {
  if (avatarBusy.value) return
  if (editing.value?.id == null) return
  if (!form.value.name?.trim()) {
    ElMessage.warning('请填写宠物昵称')
    return
  }
  if (!form.value.species) {
    ElMessage.warning('请选择物种')
    return
  }
  const payload: PetForm = {
    ...form.value,
    name: form.value.name.trim(),
    // 原因: 后端约定显式 null 表示清空字段，省略键才表示保持原值
    birthday: form.value.birthday || null,
    weight: form.value.weight ?? null
  }
  busy.value = true
  try {
    await updatePet(editing.value.id, payload)
    ElMessage.success('已保存')
    open.value = false
    void load()
  } finally {
    busy.value = false
  }
}

async function del(row: PetVo): Promise<void> {
  if (row.id == null) return
  const ok = await ElMessageBox.confirm(
    `删除「${row.name}」的档案？`, '删除宠物档案',
    { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
  ).then(() => true).catch(() => false)
  if (!ok) return
  await removePet(row.id)
  ElMessage.success('已删除')
  void load()
}

onMounted(() => { void load() })
const closeOpen = useDialogDirtyGuard(open, () => [editing.value?.id, form.value])
</script>

<template>
  <div class="page">
    <div class="pc-card filter">
      <el-input @clear="search" v-model="q.keyword" placeholder="宠物名 / 主人昵称 / 手机号" clearable class="w240"
                :prefix-icon="Search" @keyup.enter="search" />
      <el-button @click="reset">重置</el-button>
      <el-button :loading="loader.loading.value" @click="search">查询</el-button>
      <div class="sp" />
    </div>

    <div class="pc-card pc-scroll-x" tabindex="0" role="region" aria-labelledby="admin-pets-summary" :aria-busy="loader.loading.value">
      <div id="admin-pets-summary" class="admin-list-summary">
        <b>宠物档案</b>
        <el-skeleton-item v-if="phase === 'initial'" class="sk sk-inline" aria-hidden="true" />
        <span v-else-if="phase !== 'failed'">共 {{ total }} 条</span>
      </div>
      <LoadFailure v-if="loader.refreshFailed.value" message="刷新失败，正在显示上次的结果" @retry="load" />
    <LoadFailure v-if="phase === 'failed'" @retry="load" />
      <div v-else :class="{ 'pc-refreshing': phase === 'refreshing' }">
        <el-table :data="rows" :empty-text="phase === 'empty' ? '没有符合条件的宠物' : ''">
          <template #empty>
            <div v-if="phase === 'initial'" class="sk-table" aria-hidden="true">
              <el-skeleton-item v-for="i in 6" :key="i" class="sk sk-table-row" />
            </div>
            <span v-else-if="phase === 'empty'">没有符合条件的宠物</span>
          </template>
        <el-table-column label="宠物" min-width="150">
          <template #default="{ row }">
            <div class="who">
              <el-avatar :size="32" :src="$imageUrl(row.avatar)">{{ row.name?.[0] }}</el-avatar>
              <div>
                <b>{{ row.name }}</b>
                <div class="pc-muted">{{ row.species }}<span v-if="row.breed">   {{ row.breed }}</span></div>
              </div>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="性别 / 月龄" width="110">
          <template #default="{ row }">
            {{ text(PET_GENDER, row.gender) }}<span class="pc-muted">   {{ row.ageMonth ?? '—' }} 月</span>
          </template>
        </el-table-column>
        <el-table-column v-if="!store.isClinicAdmin" label="免疫" width="96">
          <template #default="{ row }">
            <StatusChip :tone="tagType(VACCINE, row.vaccineStatus)">{{ text(VACCINE, row.vaccineStatus) }}</StatusChip>
          </template>
        </el-table-column>
        <el-table-column label="主人" min-width="150">
          <template #default="{ row }">
            <div>{{ row.userNickname || '—' }}</div>
            <div class="pc-muted">{{ row.userPhone || '' }}</div>
          </template>
        </el-table-column>
        <el-table-column v-if="!store.isClinicAdmin" label="健康摘要" min-width="180">
          <template #default="{ row }">
            <span :class="hasRealAllergy(row.allergy) ? 'allergy-alert' : 'pc-muted'">{{ formatPetHealthSummary(row.allergy, row.medicalHistory) }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="!store.isClinicAdmin" label="录入" width="110">
          <template #default="{ row }">{{ toDate(row.createTime) }}</template>
        </el-table-column>
        <el-table-column v-if="!store.isClinicAdmin" label="操作" width="130" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openEdit(row as PetVo)">编辑</el-button>
            <el-button link type="danger" size="small" @click="del(row as PetVo)">删除</el-button>
          </template>
        </el-table-column>
        </el-table>
      </div>
      <el-pagination v-if="phase !== 'failed' && total > q.pageSize" v-model:current-page="q.pageNum" :page-size="q.pageSize"
                     :total="total" layout="total, prev, pager, next" background small class="pager" @current-change="load" />
    </div>

    <el-dialog :close-on-click-modal="false" v-model="open" :before-close="closeOpen" :title="`编辑   ${editing?.name || ''}`" width="min(640px, 96vw)" top="5vh">
      <el-form :model="form" label-width="86px">
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12"><el-form-item label="昵称" required><el-input v-model="form.name" maxlength="20" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item label="物种" required>
              <el-select v-model="form.species" class="full">
                <el-option v-for="s in SPECIES" :key="s" :label="s" :value="s" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12"><el-form-item label="品种"><el-input v-model="form.breed" maxlength="30" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item label="性别">
              <el-radio-group v-model="form.gender">
                <el-radio v-for="o in options(PET_GENDER)" :key="o.value" :value="o.value">{{ o.label }}</el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item label="出生日期">
              <el-date-picker v-model="form.birthday" type="date" value-format="YYYY-MM-DD" class="full" placeholder="选填" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item label="月龄">
              <el-input-number v-model="form.ageMonth" :disabled="!!form.birthday" :min="0" :max="360" class="full" controls-position="right" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item label="体重 kg">
              <el-input-number v-model="form.weight" :min="0" :max="200" :precision="2" class="full" controls-position="right" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12"><el-form-item label="毛色"><el-input v-model="form.color" maxlength="20" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item label="免疫状态">
              <el-select v-model="form.vaccineStatus" class="full">
                <el-option v-for="o in options(VACCINE)" :key="o.value" :label="o.label" :value="o.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item label="驱虫">
              <el-select v-model="form.dewormFlag" class="full">
                <el-option v-for="o in options(DEWORM)" :key="o.value" :label="o.label" :value="o.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item label="是否绝育">
              <el-switch v-model="form.isNeutered" :active-value="1" :inactive-value="0" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12"><el-form-item label="头像"><ImageUpload purpose="PET" v-model="form.avatar" :max="1" kind="admin" @pending="avatarBusy = $event" /></el-form-item></el-col>
        </el-row>
        <el-form-item label="过敏史"><el-input v-model="form.allergy" maxlength="200" /></el-form-item>
        <el-form-item label="既往病史"><el-input v-model="form.medicalHistory" type="textarea" :rows="2" maxlength="500" /></el-form-item>
        <el-form-item label="备注"><el-input v-model="form.remark" type="textarea" :rows="2" maxlength="500" /></el-form-item>
      </el-form>
      <p class="pc-muted note">填写出生日期后，月龄按出生日期计算。</p>
      <template #footer>
        <el-button @click="closeOpen">取消</el-button>
        <el-button type="primary" :loading="busy" :disabled="avatarBusy" @click="submit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.allergy-alert { color: var(--color-danger); font-weight: 600; }
.sp { flex: 1; }
.w240 { width: 240px; }
.who { display: flex; align-items: center; gap: 8px; }
.who b { font-size: 14px; }
.who .pc-muted { font-size: 12px; }
.full { width: 100%; }
.note { margin: 0; font-size: 12px; }
:deep(.el-table__empty-text:has(.sk-table)) { width: 100%; padding: 0 12px; line-height: normal; }
</style>
