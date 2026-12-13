<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { DropdownInstance } from 'element-plus'
import { toast } from '@/utils/toast'
import { useUserStore } from '@/stores/client'

const store = useUserStore()
const route = useRoute()
const router = useRouter()
const menu = ref<DropdownInstance>()
const expanded = ref(false)
watch(() => route.path, () => menu.value?.handleClose())

function logout() {
  store.logout()
  toast.info('已退出登录')
  void router.push('/')
}
</script>

<template>
  <el-dropdown ref="menu" trigger="click" placement="bottom-end" @visible-change="expanded = $event">
    <el-button class="me" :aria-expanded="expanded" @keydown.esc="menu?.handleClose()">
      <el-avatar :size="26" :src="$imageUrl(store.user?.avatar)" alt="">{{ store.nickname.slice(0, 1) }}</el-avatar>
      <em>{{ store.nickname }}</em>
    </el-button>
    <template #dropdown>
      <el-dropdown-menu>
        <el-dropdown-item @click="router.push('/me/orders')">我的预约</el-dropdown-item>
        <el-dropdown-item @click="router.push('/me/pets')">宠物档案</el-dropdown-item>
        <el-dropdown-item @click="router.push('/me/profile')">账号设置</el-dropdown-item>
        <el-dropdown-item @click="router.push('/me/records')">我的病历</el-dropdown-item>
        <el-dropdown-item divided @click="logout">退出登录</el-dropdown-item>
      </el-dropdown-menu>
    </template>
  </el-dropdown>
</template>

<style scoped>
.me.el-button :deep(> span) { gap: 8px; }

.me.el-button {
  min-height: 44px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  cursor: pointer;
  border-radius: var(--radius-sm);
}

.me em {
  font-style: normal;
  font-size: 13px;
  max-width: 96px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--color-body);
}
@media (max-width: 359px) { .me em { display: none; } }
</style>
