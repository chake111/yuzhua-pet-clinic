<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { LoginVo } from '@/api/types'
import { useAdminStore } from '@/stores/admin'
import { resolveDemoPreset } from '@/utils/demoPreset'
import { toast } from '@/utils/toast'
import LoginForm from '@/components/LoginForm.vue'

const store = useAdminStore()
const route = useRoute()
const router = useRouter()
const preset = computed(() => resolveDemoPreset('admin', route.query.demo))

function onLoginSuccess(vo: LoginVo): void {
  toast.success(`欢迎，${vo.name || vo.username || ''}`)
  const redirect = typeof route.query.redirect === 'string' && route.query.redirect ? route.query.redirect : undefined
  void router.replace(redirect || (vo.role === 'DOCTOR' ? '/admin/appointments' : '/admin/dashboard'))
}
</script>

<template>
  <LoginForm
    staff
    :login="store.login"
    :on-success="onLoginSuccess"
    :initial-username="preset?.username || ''"
    :initial-password="preset?.password || ''"
  >
    <template #switch>
      <router-link to="/" class="lnk"><span aria-hidden="true">←</span> 回到用户端</router-link>
    </template>
  </LoginForm>
</template>
