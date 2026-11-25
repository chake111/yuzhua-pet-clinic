<script setup lang="ts">
import { reactive, ref } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import type { RequestBody } from '@/api/types'

const props = withDefaults(defineProps<{
  submitRequest: (payload: RequestBody<'/client/auth/password', 'put'>) => Promise<unknown>
  autocomplete?: boolean
}>(), {
  autocomplete: false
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
  confirm: [{
    validator: (_r: unknown, v: unknown, cb: (err?: Error) => void) => {
      if (v === pw.newPassword) cb()
      else cb(new Error('两次输入的密码不一致'))
    },
    trigger: 'blur'
  }]
}

async function savePw(): Promise<void> {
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
</script>

<template>
  <el-form ref="pwRef" :model="pw" :rules="pwRules" v-bind="$attrs">
    <el-form-item label="原密码" prop="oldPassword">
      <el-input v-model="pw.oldPassword" type="password" show-password :autocomplete="autocomplete ? 'current-password' : undefined" />
    </el-form-item>
    <el-form-item label="新密码" prop="newPassword">
      <el-input v-model="pw.newPassword" type="password" show-password placeholder="6-20 位" :autocomplete="autocomplete ? 'new-password' : undefined" />
    </el-form-item>
    <el-form-item label="确认新密码" prop="confirm">
      <el-input v-model="pw.confirm" type="password" show-password :autocomplete="autocomplete ? 'new-password' : undefined" />
    </el-form-item>
  </el-form>
  <div class="ops">
    <el-button type="primary" :loading="pwSaving" @click="savePw">更新密码</el-button>
    <slot name="extra" />
  </div>
</template>

<style scoped>
.ops { display: flex; gap: 10px; }
</style>
