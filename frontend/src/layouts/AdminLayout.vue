<script setup lang="ts">
import type { Component } from 'vue'
import brandLogo from '@/assets/logo.svg'
import { BRAND } from '@/brand.ts'
import { computed, markRaw, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Avatar, Bell, Calendar, ChatDotRound, Clock, Collection, DataLine, Document,
  Expand, Fold, Notebook, OfficeBuilding, Star, Tickets, User
} from '@element-plus/icons-vue'
import { ElMessageBox } from '@/utils/messageBox'
import { defineAsyncComponent } from 'vue'
import ActiveConsultList from '@/views/admin/components/ActiveConsultList.vue'
const CommandPalette = defineAsyncComponent(() => import('@/components/AdminCommandPalette.vue'))
import { useAdminStore } from '@/stores/admin'
import StatusChip from '@/components/StatusChip.vue'

interface MenuItem {
  to: string
  label: string
  icon: Component
  roles?: readonly string[]
  badge?: boolean
}

const store = useAdminStore()
const route = useRoute()
const router = useRouter()
const viewport = ref(window.innerWidth)
const mobile = computed(() => viewport.value < 768)
const preference = ref<boolean>()
const collapsed = computed(() => !mobile.value && (preference.value ?? viewport.value < 900))
const drawer = ref(false)
const palette = ref(false)
const unread = computed(() => store.unread)
function toggleNavigation() {
  if (mobile.value) drawer.value = !drawer.value
  else preference.value = !collapsed.value
}
function closeOnSelect(event: MouseEvent) {
  if (mobile.value && event.target instanceof Element && event.target.closest('a, .el-menu-item')) drawer.value = false
}
function shortcuts(event: KeyboardEvent) {
  if (event.key === 'Escape') drawer.value = false
  if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    palette.value = true
  }
}
watch(() => route.fullPath, () => { drawer.value = false })
let timer: ReturnType<typeof setInterval> | undefined

const all: MenuItem[] = [
  { to: '/admin/dashboard', label: '工作台', icon: markRaw(DataLine) },
  { to: '/admin/appointments', label: '预约管理', icon: markRaw(Tickets) },
  { to: '/admin/schedule', label: '排班管理', icon: markRaw(Calendar), roles: ['ADMIN'] },
  { to: '/admin/my-schedule', label: '我的排班', icon: markRaw(Clock), roles: ['DOCTOR'] },
  { to: '/admin/doctors', label: '医生管理', icon: markRaw(Avatar), roles: ['ADMIN'] },
  { to: '/admin/users', label: '宠物主人', icon: markRaw(User), roles: ['ADMIN'] },
  { to: '/admin/pets', label: '宠物档案', icon: markRaw(Collection), roles: ['ADMIN'] },
  { to: '/admin/departments', label: '科室管理', icon: markRaw(OfficeBuilding), roles: ['ADMIN'] },
  { to: '/admin/records', label: '病历查询', icon: markRaw(Notebook) },
  { to: '/admin/reviews', label: '评价管理', icon: markRaw(Star) },
  { to: '/admin/consult-records', label: '问诊记录', icon: markRaw(Document), roles: ['ADMIN'] },
  { to: '/admin/consult', label: '问诊会话', icon: markRaw(ChatDotRound), roles: ['DOCTOR'], badge: true },
  { to: '/admin/notices', label: '公告科普', icon: markRaw(Bell), roles: ['ADMIN'] }
]

const menus = computed(() => all.filter(m => {
  if (store.isClinicAdmin && ['/admin/records', '/admin/consult-records'].includes(m.to)) return false
  return !m.roles || m.roles.includes(store.role)
}))
const groups = computed(() => [
  { label: '概览', paths: ['dashboard'] },
  { label: '日常业务', paths: ['appointments', 'schedule', 'my-schedule', 'records', 'reviews', 'consult-records', 'consult'] },
  { label: '档案管理', paths: ['doctors', 'users', 'pets', 'departments'] },
  { label: '内容管理', paths: ['notices'] }
].map((g) => ({
  ...g,
  items: g.paths
    .map((p) => menus.value.find((m) => m.to === `/admin/${p}`))
    .filter((m): m is MenuItem => Boolean(m))
})).filter((g) => g.items.length))
const detailCrumb = [
  { re: /^\/admin\/workbench\//, label: '接诊工作台', parent: '/admin/appointments' },
  { re: /^\/admin\/appointment\//, label: '预约详情', parent: '/admin/appointments' },
  { re: /^\/admin\/record\//, label: '病历详情', parent: '/admin/records' },
  { re: /^\/admin\/consult\//, label: '会话详情', parent: '/admin/consult' },
  { re: /^\/admin\/profile$/, label: '账号设置', parent: '' }
]
const detail = computed(() => detailCrumb.find((d) => d.re.test(route.path)))
const active = computed(() => detail.value ? detail.value.parent : menus.value.find((m) => route.path === m.to)?.to || '')
const parentLabel = computed(() => menus.value.find((m) => m.to === active.value)?.label)
const crumb = computed(() => detail.value?.label || parentLabel.value || '工作台')
const viewKey = computed(() => (Object.keys(route.params).length ? route.path : undefined))

async function poll() {
  try { await store.refreshUnread() } catch {
    // 原因: 轮询失败保留上一次角标
  }
}

function syncPoll(): void {
  clearInterval(timer)
  timer = undefined
  if (store.logged && store.isDoctor && !document.hidden) {
    timer = setInterval(() => { void poll() }, 30000)
  }
}

function onVisibilityChange(): void {
  syncPoll()
  if (!document.hidden && store.logged && store.isDoctor) {
    void poll()
  }
}

watch(() => route.path, (_, previous) => {
  if (previous.startsWith('/admin/consult/')) void poll()
})
watch(() => store.role, () => {
  void poll()
  syncPoll()
}, { immediate: true })

onBeforeUnmount(() => {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})

// 原因: localStorage 缓存可能滞后于资料修改，挂载后以服务端最新数据为准
onMounted(() => {
  document.addEventListener('visibilitychange', onVisibilityChange)
  void store.refresh().catch(() => {})
})

async function logout(): Promise<void> {
  await ElMessageBox.confirm('退出后需要重新登录，确定吗？', '退出登录', {
    type: 'warning', confirmButtonText: '退出登录', cancelButtonText: '取消'
  })
  const entry = store.isDoctor ? '/doctor/login' : '/admin/login'
  store.logout()
  void router.replace(entry)
}

function onResize(): void {
  if (mobile.value && window.innerWidth >= 768) drawer.value = false
  viewport.value = window.innerWidth
}

window.addEventListener('keydown', shortcuts)
onBeforeUnmount(() => window.removeEventListener('keydown', shortcuts))
window.addEventListener('resize', onResize)
onBeforeUnmount(() => window.removeEventListener('resize', onResize))
</script>

<template>
  <div class="shell admin-shell" :class="{ 'consult-shell': route.name === 'admin-consult-room' }">
    <a class="skip-link sr-only" href="#main-content">跳到主内容</a>
    <CommandPalette v-if="palette" :menus="menus" @close="palette = false" />
    <button v-if="mobile && drawer" class="scrim" aria-label="关闭导航" @click="drawer = false" />
    <aside v-show="!mobile || drawer" class="side" @click="closeOnSelect"  :class="{ tight: collapsed }">
      <div class="brand">
        <img class="brand-logo" :src="brandLogo" width="32" height="32" :alt="collapsed ? BRAND.name : ''" />
        <span v-if="!collapsed">{{ BRAND.name }}<small>院务工作台</small></span>
      </div>
      <nav aria-label="后台导航">
        <el-menu :default-active="active" :collapse="collapsed" :collapse-transition="false" router>
          <template v-for="group in groups" :key="group.label">
          <div v-if="!collapsed" class="nav-group">{{ group.label }}</div>
          <el-menu-item v-for="m in group.items" :key="m.to" :index="m.to">
            <el-icon><component :is="m.icon" /><i v-if="collapsed && m.badge && (unread || store.pending)" class="unread-dot" aria-label="有未读问诊" /></el-icon>
            <template #title>
              <span>{{ m.label }}</span>
              <em v-if="m.badge && store.pending" class="pending-count" :aria-label="store.pending + ' 场待接诊'">待 {{ store.pending }}</em>
              <em v-if="m.badge && unread" :aria-label="unread + ' 场未读'"  class="dot">{{ unread > 99 ? '99+' : unread }}</em>
            </template>
          </el-menu-item>
          </template>
        </el-menu>
      </nav>
    </aside>

    <div class="main" :inert="mobile && drawer">
      <header class="top">
        <el-button text class="fold" :aria-label="mobile || collapsed ? '展开导航' : '收起导航'" :aria-expanded="mobile ? drawer : !collapsed" @click="toggleNavigation">
          <el-icon :size="18"><Expand v-if="collapsed" /><Fold v-else /></el-icon>
        </el-button>
        <nav class="crumb" aria-label="面包屑">
          <ol>
            <li v-if="detail?.parent"><router-link :to="detail.parent">{{ parentLabel }}</router-link></li>
            <li v-if="detail?.parent" aria-hidden="true">/</li>
            <li aria-current="page"><b>{{ crumb }}</b></li>
          </ol>
        </nav>
        <el-dropdown trigger="click">
          <button type="button" class="me">
            <el-avatar :size="28" :src="$imageUrl(store.user?.avatar)">{{ store.name.slice(0, 1) }}</el-avatar>
            <span>
              <b>{{ store.name }} {{ store.user?.departmentName }}</b>
              <i>
                <StatusChip tone="plain">{{ store.isClinicAdmin ? '院区前台' : store.isAdmin ? '管理员' : '医生' }}</StatusChip>
              </i>
            </span>
          </button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item @click="router.push('/admin/profile')">账号与密码</el-dropdown-item>
              <el-dropdown-item v-if="store.isDoctor" @click="router.push('/admin/consult')">问诊会话</el-dropdown-item>
              <el-dropdown-item divided @click="logout">退出登录</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </header>

      <main id="main-content" class="body" tabindex="-1">
        <div v-if="!detail" class="admin-page-heading"><h1>{{ crumb }}</h1></div>
        <ActiveConsultList v-if="route.name === 'admin-consult-room' && viewport >= 1024" />
        <router-view :key="viewKey" />
      </main>
    </div>
  </div>
</template>

<style scoped>
.shell {
  display: flex;
  min-height: 100vh;
}

.side {
  width: 216px;
  flex: none;
  background: #ffffff;
  border-right: 1px solid var(--color-hairline-soft);
  transition: width .18s ease;
}

.side.tight {
  width: 64px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 15px 16px;
  color: var(--color-ink);
  font-size: 16px;
  font-weight: 700;
  letter-spacing: .3px;
  white-space: nowrap;
  overflow: hidden;
}

/* 导航以中性色为主，品牌色标记当前位置。 */
.side :deep(.el-menu) {
  --el-menu-bg-color: #ffffff;
  --el-menu-text-color: #555555;
  --el-menu-hover-bg-color: #f7f7f7;
  --el-menu-active-color: var(--color-primary-active);
  border-right: 0;
}

.side :deep(.el-menu-item.is-active) {
  background: var(--color-primary-soft);
  border-radius: 8px;
  font-weight: 600;
}

/* 菜单行是 flex 且继承 56px 行高，不定死高度的话角标会被撑成竖长胶囊 */
.dot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  margin-left: 8px;
  border-radius: var(--radius-full);
  background: var(--color-warning);
  color: #ffffff;
  font-style: normal;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
}

.main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.top {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 56px;
  padding: 0 14px 0 4px;
  background: #fff;
  border-bottom: 1px solid var(--color-hairline);
}

.crumb {
  flex: 1;
  min-width: 0;
}

.crumb b {
  display: block;
  font-size: 15px;
}

.crumb i {
  font-style: normal;
  font-size: 12px;
  color: var(--color-muted);
}

.me {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: inherit;
  cursor: pointer;
}

.me span {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  line-height: 1.25;
}

.me b {
  font-size: 13px;
}

.consult-shell .body { background: var(--color-canvas); }

.body {
  flex: 1;
  padding: 24px;
  min-width: 0;
}

@media (width <= 700px) {
  .body {
    padding: 10px;
  }
}
.side { position: sticky; top: 0; height: 100dvh; overflow-y: auto; }
.brand { min-height: 76px; }
.brand small { display: block; margin-top: 4px; font-size: 12px; font-weight: 400; color: var(--color-muted); }
.brand-logo { display: block; flex: none; width: 32px; height: 32px; }
.nav-group { padding: 20px 20px 8px; color: var(--color-muted); font-size: 12px; }
.side :deep(.el-menu-item) { height: 42px; line-height: 42px; margin: 3px 10px; border-radius: 8px; }
.side.tight :deep(.el-menu-item) { margin: 3px 0; }
.crumb ol { display: flex; align-items: center; gap: 10px; margin: 0; padding: 0; list-style: none; }
.crumb a { color: var(--color-muted); font-size: 13px; }
@media (max-width: 700px) {
  .consult-shell .side, .consult-shell .fold { display: none; }
  .consult-shell .top { padding-left: 14px; }
}
@media (prefers-reduced-motion: reduce) { .side { transition: none; } }
.unread-dot { position: absolute; inset: -3px -3px auto auto; width: 8px; height: 8px; border-radius: 50%; background: var(--color-action); }
.pending-count { margin-left: 6px; font-size: 12px; font-style: normal; color: var(--color-muted); }
@media (min-width: 1024px) {
  .consult-shell .body { display: flex; padding: 0; }
  .consult-shell .body > :last-child { flex: 1; min-width: 0; }
}
@media (max-width: 767px) {
  .admin-shell .side { display: block; position: fixed; z-index: 1100; inset: 0 auto 0 0; width: min(260px, 80vw); }
  .admin-shell .top .fold { display: inline-flex; }
  .scrim { position: fixed; inset: 0; background: var(--color-overlay-soft); z-index: 1099; border: 0; }
  .admin-shell .body { padding: 12px; }
}
</style>
