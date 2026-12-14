<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import { useUserStore } from '@/stores/client'
import { resolveSafeRedirect } from '@/utils/redirect'
import { toast } from '@/utils/toast'
import LoginForm from '@/components/LoginForm.vue'

const store = useUserStore()
const route = useRoute()
const router = useRouter()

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
  >
    <span>还没有账号？<router-link :to="{ path: '/register', query: { redirect: route.query.redirect } }"  class="lnk">注册一个</router-link></span>
    <router-link to="/doctors" class="lnk">先浏览医生</router-link>
    <template #switch>
      <router-link to="/doctor/login" class="lnk">医生工作台登录</router-link>
      <router-link to="/admin/login" class="lnk">院务管理登录</router-link>
    </template>
  </LoginForm>
</template>
