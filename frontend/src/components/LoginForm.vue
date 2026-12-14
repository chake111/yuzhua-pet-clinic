<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { demoRole, roles, saveDemo } from '@/utils/demoPreset'
import { demoLogin } from '@/api/common'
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
  heading?: string
}>(), {
  staff: false
})

const form = ref<LoginCredentials>({
  username: '',
  password: ''
})
const errors = reactive({ username: '', password: '' })
const usernameEl = ref<InputInstance>()
const passwordEl = ref<InputInstance>()
const busy = ref(false)
const failure = ref('')
function onUsernameInput() {
  if (errors.username) validateField('username')
}

function accountEnter(event: Event | KeyboardEvent) {
  if (event instanceof KeyboardEvent && event.isComposing) return event.preventDefault()
  if (form.value.username.trim() && !form.value.password) {
    event.preventDefault()
    passwordEl.value?.focus()
  }
}

const route = useRoute()
const selected = computed(() => demoRole(route.path, route.query.demo))
const choices = computed(() => {
  if (selected.value) return [selected.value]
  if (!props.staff) return ['USER'] as const
  return route.name === 'doctor-login' ? ['DOCTOR'] as const : ['RECEPTION', 'ADMIN'] as const
})

async function enter(role: keyof typeof roles) {
  if (busy.value) return
  failure.value = ''
  busy.value = true
  try {
    const user = await demoLogin(role)
    if (route.path !== roles[role].entry) return
    saveDemo(role, user)
    location.replace(roles[role].home)
  } catch (error) {
    failure.value = error instanceof Error ? error.message : '体验暂时不可用，请稍后重试'
  } finally {
    busy.value = false
  }
}

onMounted(() => { if (selected.value) void enter(selected.value) })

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
  <LoginScene :staff="staff" :heading="selected ? roles[selected].label + '体验' : heading">
    <el-form v-if="!selected" :model="form" size="large" label-position="top" novalidate @submit.prevent="submit">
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
    </el-form>
    <section class="demo-options" aria-label="免密体验">
      <el-button v-for="role in choices" :key="role" plain :disabled="busy" @click="enter(role)">
        {{ selected && busy ? '正在进入…' : '一键体验' + roles[role].label + '端' }}
      </el-button>
    </section>
    <p class="demo-note">样本每日重置，操作对其他体验者可见。请勿填写真实资料。</p>
    <p v-if="failure" role="alert">{{ failure }}</p>
    <div v-if="!selected && $slots.default" class="foot"><slot /></div>
    <template #switch>
      <a v-if="selected" class="lnk" href="/demo/">返回角色选择</a>
      <slot v-else name="switch" />
    </template>
  </LoginScene>
</template>

<style scoped>
.demo-options { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
.demo-options .el-button { flex: 1; margin: 0; min-height: 44px; }
.demo-note { margin: 10px 0 0; color: var(--color-muted); font-size: 13px; line-height: 1.6; }
.field-error { color: var(--color-danger-text); font-size: var(--font-label); line-height: 1.5; padding-top: 4px; }
</style>
