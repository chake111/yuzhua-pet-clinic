<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { Lock, User } from '@element-plus/icons-vue'
import type { InputInstance } from 'element-plus'
import LoginScene from '@/components/LoginScene.vue'
import type { LoginVo } from '@/api/types'

interface LoginCredentials {
  username: string
  password: string
}

const props = withDefaults(defineProps<{
  login: (form: LoginCredentials) => Promise<LoginVo>
  onSuccess: (vo: LoginVo) => void
  staff?: boolean
  initialUsername?: string
  heading?: string
}>(), {
  staff: false,
  initialUsername: ''
})

const form = ref<LoginCredentials>({
  username: props.initialUsername || '',
  password: ''
})
let usernameEdited = false
const errors = reactive({ username: '', password: '' })
const usernameEl = ref<InputInstance>()
const passwordEl = ref<InputInstance>()
const busy = ref(false)
const failure = ref('')
function onUsernameInput() {
  usernameEdited = true
  if (errors.username) validateField('username')
}

function accountEnter(event: Event | KeyboardEvent) {
  if (event instanceof KeyboardEvent && event.isComposing) return event.preventDefault()
  if (form.value.username.trim() && !form.value.password) {
    event.preventDefault()
    passwordEl.value?.focus()
  }
}

watch(() => props.initialUsername, (value) => {
  if (!usernameEdited) {
    form.value.username = value || ''
    if (form.value.username) errors.username = ''
  }
})

function validateField(field: 'username' | 'password'): boolean {
  if (field === 'username') {
    errors.username = form.value.username ? '' : '请输入账号'
    return !errors.username
  }
  errors.password = form.value.password && form.value.password.length >= 6 ? '' : '密码至少 6 位'
  return !errors.password
}

function validate(): boolean {
  const okUser = validateField('username')
  const okPass = validateField('password')
  if (!okUser) {
    usernameEl.value?.focus()
  } else if (!okPass) {
    passwordEl.value?.focus()
  }
  return okUser && okPass
}

function guardComposing(event: Event | KeyboardEvent): void {
  if (event instanceof KeyboardEvent && event.isComposing) event.preventDefault()
}

async function submit(): Promise<void> {
  if (busy.value) return
  if (!validate()) return
  failure.value = ''
  busy.value = true
  try {
    const vo = await props.login(form.value)
    props.onSuccess(vo)
  } catch (error) {
    failure.value = error instanceof Error ? error.message : '登录失败，请重试'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <LoginScene :staff="staff" :heading="heading">
    <el-form :model="form" size="large" label-position="top" novalidate @submit.prevent="submit">
      <el-form-item label="账号" for="login-username" required :error="errors.username">
        <el-input id="login-username" ref="usernameEl" v-model.trim="form.username"
                  name="username" autocomplete="username" enterkeyhint="next" required
                  autocorrect="off" autocapitalize="none" spellcheck="false"
                  placeholder="请输入登录账号" :prefix-icon="User" clearable
                  :aria-invalid="!!errors.username" :aria-describedby="errors.username ? 'login-username-error' : undefined"
                  @blur="validateField('username')" @input="onUsernameInput"
                  @keydown.enter="accountEnter" />
        <template #error="{ error }"><span id="login-username-error" class="field-error">{{ error }}</span></template>
      </el-form-item>
      <el-form-item label="密码" for="login-password" required :error="errors.password">
        <el-input id="login-password" ref="passwordEl" v-model="form.password" name="password" type="password"
                  required minlength="6" autocomplete="current-password" enterkeyhint="done"
                  autocorrect="off" autocapitalize="none" spellcheck="false"
                  placeholder="请输入密码" :prefix-icon="Lock" show-password
                  :aria-invalid="!!errors.password" :aria-describedby="errors.password ? 'login-password-error' : undefined"
                  @blur="validateField('password')" @input="errors.password && validateField('password')"
                  @keydown.enter="guardComposing" />
        <template #error="{ error }"><span id="login-password-error" class="field-error">{{ error }}</span></template>
      </el-form-item>
      <el-button native-type="submit" type="primary" class="go" :loading="busy">
        {{ busy ? '登录中…' : '登录' }}
      </el-button>
      <p v-if="failure" role="alert">{{ failure }}</p>
    </el-form>
    <div v-if="$slots.default" class="foot"><slot /></div>
    <template #switch><slot name="switch" /></template>
  </LoginScene>
</template>

<style scoped>
.field-error { color: var(--color-danger-text); font-size: var(--font-label); line-height: 1.5; padding-top: 4px; }
</style>
