<script setup lang="ts">
import { currentDemo, endDemo } from '@/utils/demoPreset'

import CheckoutReturn from './components/CheckoutReturn.vue'
import { computed, markRaw, onMounted, type Component } from 'vue'
import { toast } from '@/utils/toast'
import { useRouter, useRoute } from 'vue-router'
import { Notebook, Setting, Sunny, Tickets } from '@element-plus/icons-vue'
import { useUserStore } from '@/stores/client'
import { maskPhone } from '@/utils/format'

interface MineNavItem {
  to: string
  label: string
  icon: Component
}

const store = useUserStore()
const router = useRouter()
function logout() {
  if (currentDemo()) return endDemo()
  store.logout()
  toast.info('已退出登录')
  void router.replace('/')
}
const route = useRoute()
const checkout = computed(() => route.name === 'my-orders'
  ? /^#(receipt|order)-([a-zA-Z0-9]{1,48})$/.exec(route.hash)
  : null)

const nav: MineNavItem[] = [
  { to: '/me/orders', label: '我的预约', icon: markRaw(Tickets) },
  { to: '/me/pets', label: '宠物档案', icon: markRaw(Sunny) },
  { to: '/me/records', label: '病历处方', icon: markRaw(Notebook) },
  { to: '/me/profile', label: '账号设置', icon: markRaw(Setting) }
].filter(item => !currentDemo() || item.to !== '/me/profile')

onMounted(() => {
  // 原因: 首屏先渲染本地缓存资料避免阻塞，再静默刷新最新用户信息
  if (route.name !== 'my-profile') void store.refresh().catch(() => {})
})
const on = (to: string): boolean => route.path === to
</script>

<template>
  <!-- 原因: 个人中心子页共用此外壳容器，统一控制页面边距 -->
  <CheckoutReturn v-if="checkout" :key="route.hash" :pay-no="checkout[2]!" :receipt="checkout[1] === 'receipt'" />
  <div v-else class="pc-narrow">
    <section class="pc-card prof">
      <el-avatar :size="52" :src="$imageUrl(store.user?.avatar)" alt="">{{ store.nickname?.[0] }}</el-avatar>
      <div class="txt">
        <b>{{ store.nickname || '未命名用户' }}</b>
        <span class="pc-muted">{{ maskPhone(store.user?.phone) }} 账号 {{ store.user?.username }}</span>
      </div>
    </section>

    <nav class="tabs" aria-label="个人中心导航">
      <router-link v-for="n in nav" :key="n.to" :to="n.to" class="tab" :class="{ on: on(n.to) }" :aria-label="n.label" :aria-current="on(n.to) ? 'page' : undefined">
        <el-icon aria-hidden="true"><component :is="n.icon" /></el-icon>
        {{ n.label }}
      </router-link>
    </nav>

    <router-view />
    <el-button class="sign-out" @click="logout">{{ currentDemo() ? '结束体验' : '退出登录' }}</el-button>
  </div>
</template>

<style scoped>
.sign-out { display: flex; margin: 24px auto; }
.prof { display: flex; align-items: center; gap: 12px; }
.txt { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.txt b { font-size: 16px; font-weight: 600; color: var(--color-ink); }
.txt .pc-muted { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 16px 0; }
.tab {
  display: flex; flex-direction: column; align-items: center; gap: 4px;
  background: var(--color-canvas); border: 1px solid var(--color-hairline);
  border-radius: var(--radius-sm);
  padding: 10px 2px; font-size: 13px; font-weight: 600; color: var(--color-muted);
}
@media (hover: hover) and (pointer: fine) {
  .tab:hover { border-color: var(--color-border-strong); }
}
/* 选中是"当前在哪"，不是"可以点"：用 ink 实心，不用品牌红 */
.tab.on {
  border-color: var(--color-ink);
  background: var(--color-ink);
  color: var(--color-on-primary);
}
.prof { padding: 12px 16px; }
.txt b { overflow-wrap: anywhere; }
.tab { min-height: 52px; justify-content: center; }
</style>
