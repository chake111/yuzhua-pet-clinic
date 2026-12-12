<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import type { RequestBody } from '@/api/types'

const props = withDefaults(defineProps<{
  submitRequest: (payload: RequestBody<'/client/auth/password', 'put'>) => Promise<unknown>
  autocomplete?: boolean
}>(), {
  autocomplete: true
})
defineOptions({ inheritAttrs: false })

const pwSaving = ref(false)
const pwRef = ref<FormInstance | null>(null)

const pw = reactive({ oldPassword: '', newPassword: '', confirm: '' })

const pwRules: FormRules = {
  oldPassword: [{ required: true, message: '请输入原密码', trigger: 'blur' }],
  newPassword: [
    { required: true, message: '请输入新密码', trigger: 'blur' },
    { min: 6, max: 20, message: '密码长度需为 6-20 位', trigger: 'blur' }
  ],
  confirm: [{ required: true, message: '请确认新密码', trigger: 'blur' }, {
    validator: (_r: unknown, v: unknown, cb: (err?: Error) => void) => {
      if (v === pw.newPassword) cb()
      else cb(new Error('两次输入的密码不一致'))
    },
    trigger: 'blur'
  }]
}

function guardComposing(event: Event | KeyboardEvent): void {
  if (event instanceof KeyboardEvent && event.isComposing) event.preventDefault()
}

async function savePw(): Promise<void> {
  if (pwSaving.value) return
  if (!(await pwRef.value?.validate().catch(() => false))) return
  pwSaving.value = true
  try {
    await props.submitRequest({ oldPassword: pw.oldPassword, newPassword: pw.newPassword })
    Object.assign(pw, { oldPassword: '', newPassword: '', confirm: '' })
    pwRef.value?.resetFields()
    ElMessage.success('密码已更新')
  } finally {
    pwSaving.value = false
  }
}
watch(() => pw.newPassword, () => {
  if (pw.confirm) void pwRef.value?.validateField('confirm').catch(() => {})
})
</script>

<template>
  <el-form ref="pwRef" :model="pw" :rules="pwRules" v-bind="$attrs" @submit.prevent="savePw">
    <el-form-item label="原密码" prop="oldPassword">
      <el-input v-model="pw.oldPassword" name="oldPassword" type="password" show-password :autocomplete="autocomplete ? 'current-password' : undefined" @keydown.enter="guardComposing" />
    </el-form-item>
    <el-form-item label="新密码" prop="newPassword">
      <el-input v-model="pw.newPassword" name="newPassword" type="password" show-password placeholder="6-20 位" :autocomplete="autocomplete ? 'new-password' : undefined" @keydown.enter="guardComposing" />
    </el-form-item>
    <el-form-item label="确认新密码" prop="confirm">
      <el-input v-model="pw.confirm" name="confirm" type="password" show-password :autocomplete="autocomplete ? 'new-password' : undefined" @keydown.enter="guardComposing" />
    </el-form-item>
    <div class="ops">
      <el-button type="primary" native-type="submit" size="default" :loading="pwSaving">更新密码</el-button>
      <slot name="extra" />
    </div>
  </el-form>
</template>

<style scoped>
.ops { display: flex; gap: 10px; }
</style>
