<script setup lang="ts">
import { confirmation } from '@/utils/confirmation'
import { onBeforeRouteLeave } from 'vue-router'
import { clinicToday } from '@/utils/clinicTime'
import { reactive, ref, watch } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import type { PetForm as PetFormPayload, PetVo } from '@/api/types'
import { createPet, updatePet } from '@/api/user'
import { PET_GENDER, SPECIES, VACCINE, options } from '@/utils/dict'
import ImageUpload from '@/components/ImageUpload.vue'

interface PetFormState {
  name: string
  species: string
  breed: string
  gender: number
  birthday: string
  ageMonth?: number
  weight: number | null
  color: string
  isNeutered: number
  vaccineStatus: number
  dewormFlag: number
  avatar: string
  allergy: string
  medicalHistory: string
  remark: string
}

const props = defineProps<{
  compact?: boolean
  modelValue?: boolean
  pet?: PetVo | null
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [pet?: PetVo]
}>()

const blank = (): PetFormState => ({
  name: '', species: SPECIES[0], breed: '', gender: 1, birthday: '', ageMonth: undefined, weight: null,
  color: '', isNeutered: 0, vaccineStatus: 0, dewormFlag: 0, avatar: '',
  allergy: '', medicalHistory: '', remark: ''
})

const form = reactive<PetFormState>(blank())
const ref0 = ref<FormInstance | null>(null)
const busy = ref(false)
const uploading = ref(false)
const expanded = ref(false)
let original = ''
let confirming = false
async function allowClose() {
  if (!props.modelValue) return true
  if (busy.value || confirming) return false
  const target = props.pet
  const current = JSON.stringify(buildPayload())
  if (!uploading.value && original === current) return true
  confirming = true
  try {
    const accepted = await confirmation.ask('宠物档案有未保存的修改，确定放弃？', '放弃修改')
    return !!accepted && !busy.value && target === props.pet && current === JSON.stringify(buildPayload())
  } finally { confirming = false }
}
async function cancel() { if (await allowClose()) emit('update:modelValue', false) }
function future(date: Date) {
  return date.getTime() > new Date(clinicToday() + 'T23:59:59+08:00').getTime()
}
onBeforeRouteLeave(allowClose)

const rules: FormRules<PetFormState> = {
  name: [
    { required: true, message: '请填写宠物昵称', trigger: 'blur' },
    { max: 20, message: '宠物昵称不超过 20 字', trigger: 'blur' }
  ],
  species: [{ required: true, message: '请选择宠物种类', trigger: 'change' }]
}

watch(() => props.modelValue, (open) => {
  if (!open) return
  Object.assign(form, blank(), props.pet || {})
  original = JSON.stringify(buildPayload())
  expanded.value = !props.compact
  ref0.value?.clearValidate()
})

function buildPayload(): PetFormPayload {
  // 原因: 仅提交可编辑档案字段，不回传 id、userId 与系统维护时间；显式 null 表示清空字段
  return {
    name: form.name,
    species: form.species,
    breed: form.breed,
    gender: form.gender,
    birthday: form.birthday || null,
    ageMonth: form.birthday ? undefined : form.ageMonth ?? null,
    weight: form.weight ?? null,
    color: form.color,
    isNeutered: form.isNeutered,
    vaccineStatus: form.vaccineStatus,
    dewormFlag: form.dewormFlag,
    avatar: form.avatar,
    allergy: form.allergy,
    medicalHistory: form.medicalHistory,
    remark: form.remark
  }
}

async function submit(): Promise<void> {
  if (busy.value || uploading.value) return
  form.name = form.name.trim()
  busy.value = true
  try {
    const valid = await ref0.value?.validate().catch(() => false)
    if (!valid) return
    const payload = buildPayload()
    let created: PetVo | undefined
    const petId = props.pet?.id
    if (petId) await updatePet(petId, payload)
    else created = await createPet(payload)
    ElMessage.success(petId ? '档案已更新' : '宠物档案已建好')
    emit('saved', created)
    emit('update:modelValue', false)
  } catch {
    // 原因: 请求层已提示失败原因，保留表单输入供重试
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <el-dialog :model-value="modelValue" :title="pet?.id ? '编辑宠物档案' : '添加宠物'"
             width="min(520px, 92vw)" top="6vh" append-to-body destroy-on-close :before-close="cancel" :close-on-click-modal="false"
             @update:model-value="emit('update:modelValue', $event)">
    <el-form ref="ref0" :model="form" :rules="rules" label-position="top">
      <el-row :gutter="12">
        <el-col :xs="24" :sm="12">
          <el-form-item label="头像">
            <ImageUpload purpose="PET" @pending="uploading = $event" v-model="form.avatar" :max="1" label="宠物照片" />
          </el-form-item>
        </el-col>
        <el-col :xs="24" :sm="12"><el-form-item label="昵称" prop="name"><el-input v-model="form.name" maxlength="20" /></el-form-item></el-col>
        <el-col :xs="24" :sm="12">
          <el-form-item label="种类" prop="species">
            <el-select v-model="form.species" class="full">
              <el-option v-for="s in SPECIES" :key="s" :label="s" :value="s" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :xs="24" :sm="12"><el-form-item label="品种"><el-input v-model="form.breed" placeholder="如 英短 / 金毛" maxlength="30" /></el-form-item></el-col>
        <el-col :xs="24" :sm="12">
          <el-form-item label="性别">
            <el-radio-group v-model="form.gender">
              <el-radio v-for="o in options(PET_GENDER)" :key="o.value" :value="o.value">{{ o.label }}</el-radio>
            </el-radio-group>
          </el-form-item>
        </el-col>
        <el-col v-if="compact" :span="24">
          <el-button link :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? '收起选填资料' : '补充生日、体重与健康资料' }}</el-button>
        </el-col>
        <template v-if="expanded">
        <el-col :xs="24" :sm="12">
          <el-form-item label="生日">
            <el-date-picker v-model="form.birthday" type="date" :disabled-date="future" value-format="YYYY-MM-DD"
                            placeholder="请选择出生日期" class="full" />
          </el-form-item>
        </el-col>
        <el-col v-if="!form.birthday" :xs="24" :sm="12"><el-form-item label="月龄（生日未知时选填）">
          <el-input-number v-model="form.ageMonth" :min="0" :max="600" :precision="0" class="full" controls-position="right" />
        </el-form-item></el-col>
        <el-col :xs="24" :sm="12"><el-form-item label="体重(kg)"><el-input-number v-model="form.weight" :min="0" :max="200" :precision="2" :step="0.5" class="full" controls-position="right" /></el-form-item></el-col>
        <el-col :xs="24" :sm="12"><el-form-item label="毛色"><el-input v-model="form.color" maxlength="20" /></el-form-item></el-col>
        <el-col :xs="24" :sm="12">
          <el-form-item label="绝育">
            <el-switch v-model="form.isNeutered" :active-value="1" :inactive-value="0" active-text="已绝育" aria-label="绝育" />
          </el-form-item>
        </el-col>
        <el-col :xs="24" :sm="12">
          <el-form-item label="疫苗">
            <el-select v-model="form.vaccineStatus" class="full">
              <el-option v-for="o in options(VACCINE)" :key="o.value" :label="o.label" :value="o.value" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :xs="24" :sm="12">
          <el-form-item label="驱虫">
            <el-switch v-model="form.dewormFlag" :active-value="1" :inactive-value="0" active-text="已驱虫" aria-label="驱虫" />
          </el-form-item>
        </el-col>
        </template>
      </el-row>
      <el-form-item label="过敏史"><el-input v-model="form.allergy" type="textarea" :rows="2" maxlength="200" show-word-limit /></el-form-item>
      <el-form-item v-if="expanded" label="既往病史"><el-input v-model="form.medicalHistory" type="textarea" :rows="2" maxlength="500" show-word-limit /></el-form-item>
      <el-form-item v-if="expanded" label="备注"><el-input v-model="form.remark" maxlength="200" /></el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="cancel">取消</el-button>
      <el-button type="primary" :loading="busy" :disabled="uploading" @click="submit">保存</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.full { width: 100%; }
:deep(.el-date-editor.el-input) { width: 100%; }
:deep(.el-radio-group) { flex-wrap: wrap; }
</style>
