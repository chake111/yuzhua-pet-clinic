<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { LoginVo } from '@/api/types'
import { useAdminStore } from '@/stores/admin'
import { resolveDemoPreset } from '@/utils/demoPreset'
import { resolveSafeRedirect } from '@/utils/redirect'
import { toast } from '@/utils/toast'
import LoginForm from '@/components/LoginForm.vue'

const store = useAdminStore()
const route = useRoute()
const router = useRouter()
const doctorEntry = computed(() => route.name === 'doctor-login')
const preset = computed(() => resolveDemoPreset('admin', route.query.demo))

function onLoginSuccess(vo: LoginVo): void {
  toast.success(`欢迎，${vo.name || vo.username || ''}`)
  const fallback = vo.role === 'DOCTOR' || vo.clinicId != null ? '/admin/appointments' : '/admin/dashboard'
  const redirect = resolveSafeRedirect(route.query.redirect, 'admin', fallback)
  void router.replace(redirect)
}
</script>

<template>
  <LoginForm
    staff
    :key="route.path"
    :heading="doctorEntry ? '医生工作台登录' : '院务管理登录'"
    :login="form => store.login(form, doctorEntry)"
    :on-success="onLoginSuccess"
    :initial-username="preset?.username || ''"
  >
    <template #switch>
      <router-link to="/" class="lnk">返回首页</router-link>
      <router-link v-if="doctorEntry" to="/admin/login" class="lnk">院务管理登录</router-link>
      <router-link v-else to="/doctor/login" class="lnk">医生工作台登录</router-link>
    </template>
  </LoginForm>
</template>
