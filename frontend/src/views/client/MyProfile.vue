<script setup lang="ts">
import { useFormDraft } from '@/composables/useFormDraft'
import { onMounted, reactive, ref } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import type { LoginVo, UserVo, Schema } from '@/api/types'
import { changePassword, updateProfile, clinicalGrants, revokeGrant } from '@/api/user'
import { useUserStore } from '@/stores/client'
import { options, USER_GENDER } from '@/utils/dict'
import { toDate } from '@/utils/format'
import ChangePasswordForm from '@/components/ChangePasswordForm.vue'
import ImageUpload from '@/components/ImageUpload.vue'

interface ProfileFormState {
  nickname: string
  avatar: string
  phone: string
  email: string
  gender: number
  city: string
  address: string
}

const store = useUserStore()
const grants = ref<Schema<'Grant'>[]>([])
const grantError = ref(false)
const demo = ref(false)
onMounted(async () => {
  demo.value = Boolean((await window.__YZ_SPACE__)?.enabled)
  try {
    grants.value = await clinicalGrants()
  } catch {
    grantError.value = true
  }
})
async function revoke(id: number) {
  await revokeGrant(id)
  grants.value = grants.value.filter(item => item.id !== id)
  ElMessage.success('已撤销本次跨院查阅授权')
}
const uploading = ref(false)
const saving = ref(false)

const form = reactive<ProfileFormState>({
  nickname: '', avatar: '', phone: '', email: '', gender: 0, city: '', address: ''
})

const draft = useFormDraft(form, 'profile', store.userId)
const rules: FormRules<ProfileFormState> = {
  nickname: [{ required: true, message: '请输入昵称', trigger: 'blur' }, { max: 20, message: '昵称不超过 20 字', trigger: 'blur' }],
  phone: [{ pattern: /^$|^1[3-9]\d{9}$/, message: '手机号格式不正确', trigger: 'blur' }],
  email: [{ type: 'email', message: '邮箱格式不正确', trigger: 'blur' }]
}
const ref0 = ref<FormInstance | null>(null)

function fill(u: Partial<LoginVo & UserVo> | null | undefined): void {
  const data = u || {}
  form.nickname = data.nickname || data.name || ''
  form.gender = data.gender ?? 0
  form.avatar = data.avatar || ''
  form.phone = data.phone || ''
  form.email = data.email || ''
  form.city = data.city || ''
  form.address = data.address || ''
}

function guardComposing(event: Event | KeyboardEvent): void {
  if (event instanceof KeyboardEvent && event.isComposing) event.preventDefault()
}

async function save(): Promise<void> {
  if (saving.value || uploading.value) return
  const valid = await ref0.value?.validate().catch(() => false)
  if (!valid) return
  saving.value = true
  try {
    const submitted = JSON.stringify(form)
    await updateProfile({ ...form, gender: Number(form.gender) })
    draft.saved(submitted)
    await store.refresh()
    if (!draft.dirty()) { fill(store.user); draft.saved() }
    ElMessage.success('资料已保存')
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  fill(store.user)
  await draft.start()
  const me = await store.refresh().catch(() => store.user)
  if (!draft.dirty()) { fill(me); draft.saved() }
})
</script>

<template>
  <div class="wrap">
    <h1 class="pc-title">账号设置</h1>
    <section class="pc-card">
      <h2>基本资料</h2>
      <el-form ref="ref0" :model="form" :rules="rules" label-width="72px" label-position="top" size="small" @submit.prevent="save">
        <el-form-item label="头像">
          <ImageUpload purpose="PROFILE" @pending="uploading = $event" v-model="form.avatar" :max="1" />
        </el-form-item>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12"><el-form-item label="昵称" prop="nickname"><el-input v-model="form.nickname" name="nickname" autocomplete="nickname" maxlength="20" @keydown.enter="guardComposing" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item label="性别">
              <el-radio-group v-model="form.gender">
                <el-radio v-for="o in options(USER_GENDER)" :key="o.value" :value="o.value">{{ o.label }}</el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12"><el-form-item label="手机号" prop="phone"><el-input v-model="form.phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="11" @keydown.enter="guardComposing" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12"><el-form-item label="邮箱" prop="email"><el-input v-model="form.email" name="email" type="email" inputmode="email" autocomplete="email" maxlength="60" @keydown.enter="guardComposing" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12"><el-form-item label="城市"><el-input v-model="form.city" name="city" autocomplete="address-level2" maxlength="30" @keydown.enter="guardComposing" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12"><el-form-item label="地址"><el-input v-model="form.address" name="address" autocomplete="street-address" maxlength="120" @keydown.enter="guardComposing" /></el-form-item></el-col>
        </el-row>
        <p class="pc-muted tip">
          登录账号 {{ store.user?.username }} 注册于 {{ toDate(store.user?.createTime) }}。账号名注册后不可修改。
        </p>
        <el-button type="primary" native-type="submit" size="default" :loading="saving">保存资料</el-button>
      </el-form>
    </section>

    <section class="pc-card">
      <h2>跨院病历授权</h2>
      <p class="pc-muted tip">仅在本次接诊期间有效，最长 24 小时。撤销后将停止签发新的附件链接。</p>
      <p v-if="grantError" role="alert">授权记录加载失败，请刷新后重试。</p>
      <p v-else-if="!grants.length" class="pc-muted">暂无授权</p>
      <div v-for="grant in grants" :key="grant.id">
        {{ grant.appointmentId ? '预约单 ' + grant.appointmentId : '问诊 ' + grant.sessionId }}
        <el-button type="primary" link @click="revoke(grant.id)">撤销授权</el-button>
      </div>
    </section>
    <section v-if="!demo" class="pc-card">
      <h2>修改密码</h2>
      <ChangePasswordForm label-width="72px" label-position="top" size="small" :submit-request="changePassword" />
    </section>
  </div>
</template>

<style scoped>
.wrap { display: flex; flex-direction: column; gap: 12px; }
h2 { margin: 0 0 16px; font-size: 16px; font-weight: 600; color: var(--color-ink); }
.tip { font-size: var(--font-label); line-height: 1.6; margin: 4px 0 12px; }
:deep(.el-form-item) { margin-bottom: 16px; }
.wrap > h1 { margin-bottom: 0; }
.tip { overflow-wrap: anywhere; }
:deep(.el-form-item__label) { font-size: 14px; margin-bottom: 6px; }
</style>
