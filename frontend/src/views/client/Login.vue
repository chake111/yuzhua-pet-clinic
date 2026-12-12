<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useUserStore } from '@/stores/client'
import { resolveDemoPreset } from '@/utils/demoPreset'
import { resolveSafeRedirect } from '@/utils/redirect'
import { toast } from '@/utils/toast'
import LoginForm from '@/components/LoginForm.vue'

const store = useUserStore()
const route = useRoute()
const router = useRouter()
const demoPreset = computed(() => resolveDemoPreset('client', route.query.demo))
const initialUsername = computed(() => demoPreset.value?.username || '')
const initialPassword = computed(() => demoPreset.value?.password || '')

function onLoginSuccess(): void {
  toast.success('欢迎回来')
  const redirect = resolveSafeRedirect(route.query.redirect, 'client', '/')
  void router.replace(redirect)
}
</script>

<template>
  <LoginForm
    :login="store.login"
    :on-success="onLoginSuccess"
    :initial-username="initialUsername"
    :initial-password="initialPassword"
  >
    <span>还没有账号？<router-link :to="{ path: '/register', query: { redirect: route.query.redirect } }"  class="lnk">注册一个</router-link></span>
    <router-link to="/doctors" class="lnk">先浏览医生</router-link>
    <template #switch>
      <router-link to="/admin/login" class="lnk">医生与管理员登录 <span aria-hidden="true">→</span></router-link>
    </template>
  </LoginForm>
</template>
