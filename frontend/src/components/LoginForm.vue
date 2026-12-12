<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import EntryIcon from '@/components/EntryIcon.vue'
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
  initialPassword?: string
}>(), {
  staff: false,
  initialUsername: '',
  initialPassword: ''
})

const form = ref<LoginCredentials>({
  username: props.initialUsername || '',
  password: props.initialPassword || ''
})
const edited = { username: false, password: false }
const errors = reactive({ username: '', password: '' })
const usernameEl = ref<HTMLInputElement | null>(null)
const passwordEl = ref<HTMLInputElement | null>(null)
const showPwd = ref(false)
const busy = ref(false)
const failure = ref('')
function accountEnter(event: KeyboardEvent) {
  if (event.isComposing) return event.preventDefault()
  if (form.value.username.trim() && !form.value.password) {
    event.preventDefault()
    passwordEl.value?.focus()
  }
}

watch(() => props.initialUsername, (value) => {
  if (!edited.username) {
    form.value.username = value || ''
    if (form.value.username) errors.username = ''
  }
})
watch(() => props.initialPassword, (value) => {
  if (!edited.password) {
    form.value.password = value || ''
    if (form.value.password && form.value.password.length >= 6) errors.password = ''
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

function clearUsername(): void {
  edited.username = true
  form.value.username = ''
}

function guardComposing(event: KeyboardEvent): void {
  if (event.isComposing) event.preventDefault()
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
  <LoginScene :staff="staff">
    <!-- 原因: 使用原生表单控件配合 Element Plus 同名类名，避免将 el-form 依赖打入首屏入口包 -->
    <form class="el-form el-form--large el-form--label-top" novalidate @submit.prevent="submit">
      <div class="el-form-item el-form-item--large el-form-item--label-top is-required" :class="{ 'is-error': errors.username }">
        <label class="el-form-item__label" for="login-username">账号</label>
        <div class="el-form-item__content">
          <div class="el-input el-input--large el-input--prefix el-input--suffix">
            <div class="el-input__wrapper">
              <span class="el-input__prefix">
                <span class="el-input__prefix-inner">
                  <EntryIcon name="User" />
                </span>
              </span>
              <input
                id="login-username"
                ref="usernameEl"
                v-model.trim="form.username"
                class="el-input__inner"
                type="text"
                name="username"
                required
                autocomplete="username"
                enterkeyhint="next"
                autocorrect="off"
                autocapitalize="none"
                spellcheck="false"
                placeholder="请输入登录账号"
                :aria-invalid="errors.username ? 'true' : undefined"
                :aria-describedby="errors.username ? 'login-username-error' : undefined"
                @blur="validateField('username')"
                @input="edited.username = true; if (errors.username) validateField('username')"
                @keydown.enter="accountEnter"
              />
              <span v-if="form.username" class="el-input__suffix">
                <span class="el-input__suffix-inner">
                  <button
                    type="button"
                    class="el-input__icon el-input__clear"
                    aria-label="清空账号"
                    @mousedown.prevent
                    @click="clearUsername"
                  >
                    <EntryIcon name="CircleClose" />
                  </button>
                </span>
              </span>
            </div>
          </div>
          <div v-if="errors.username" id="login-username-error" class="el-form-item__error">{{ errors.username }}</div>
        </div>
      </div>

      <div class="el-form-item el-form-item--large el-form-item--label-top is-required" :class="{ 'is-error': errors.password }">
        <label class="el-form-item__label" for="login-password">密码</label>
        <div class="el-form-item__content">
          <div class="el-input el-input--large el-input--prefix el-input--suffix">
            <div class="el-input__wrapper">
              <span class="el-input__prefix">
                <span class="el-input__prefix-inner">
                  <EntryIcon name="Lock" />
                </span>
              </span>
              <input
                id="login-password"
                ref="passwordEl"
                v-model="form.password"
                class="el-input__inner"
                :type="showPwd ? 'text' : 'password'"
                name="password"
                required
                minlength="6"
                autocomplete="current-password"
                enterkeyhint="done"
                autocorrect="off"
                autocapitalize="none"
                spellcheck="false"
                placeholder="请输入密码"
                :aria-invalid="errors.password ? 'true' : undefined"
                :aria-describedby="errors.password ? 'login-password-error' : undefined"
                @blur="validateField('password')"
                @input="edited.password = true; if (errors.password) validateField('password')"
                @keydown.enter="guardComposing"
              />
              <span v-if="form.password" class="el-input__suffix">
                <span class="el-input__suffix-inner">
                  <button
                    type="button"
                    class="el-input__icon el-input__password"
                    :aria-label="showPwd ? '隐藏密码' : '显示密码'"
                    :aria-pressed="showPwd"
                    @mousedown.prevent
                    @click="showPwd = !showPwd"
                  >
                    <EntryIcon :name="showPwd ? 'View' : 'Hide'" />
                  </button>
                </span>
              </span>
            </div>
          </div>
          <div v-if="errors.password" id="login-password-error" class="el-form-item__error">{{ errors.password }}</div>
        </div>
      </div>

      <button
        type="submit"
        class="el-button el-button--primary el-button--large go"
        :class="{ 'is-loading': busy, 'is-disabled': busy }"
        :disabled="busy"
      >
        <span>{{ busy ? '登录中…' : '登录' }}</span>
      </button>
      <p v-if="failure" role="alert">{{ failure }}</p>
    </form>
    <div v-if="$slots.default" class="foot"><slot /></div>
    <template #switch><slot name="switch" /></template>
  </LoginScene>
</template>
