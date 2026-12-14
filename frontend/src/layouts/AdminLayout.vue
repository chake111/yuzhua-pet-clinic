<script setup lang="ts">
import 'element-plus/es/components/message/style/css'
import { currentDemo } from '@/utils/demoPreset'
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Expand, Fold } from '@element-plus/icons-vue'
import { ElMessageBox } from '@/utils/messageBox'
import AdminSidebar from './AdminSidebar.vue'
import { adminMenus } from './adminMenus'
import ActiveConsultList from '@/views/admin/components/ActiveConsultList.vue'
import { useAdminStore } from '@/stores/admin'
import StatusChip from '@/components/StatusChip.vue'

const CommandPalette = defineAsyncComponent(() => import('@/components/AdminCommandPalette.vue'))
const demo = currentDemo()
const DemoMenu = defineAsyncComponent(() => import('@/components/DemoMenu.vue'))
const store = useAdminStore()
const route = useRoute()
const router = useRouter()
const viewport = ref(window.innerWidth)
const mobile = computed(() => viewport.value < 768)
const preference = ref<boolean>()
const collapsed = computed(() => !mobile.value && (preference.value ?? viewport.value < 900))
const drawer = ref(false)
const palette = ref(false)
function toggleNavigation() {
  if (mobile.value) drawer.value = !drawer.value
  else preference.value = !collapsed.value
}
function shortcuts(event: KeyboardEvent) {
  if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    palette.value = true
  }
}
watch(() => route.fullPath, () => { drawer.value = false })
let timer: ReturnType<typeof setInterval> | undefined

const menus = computed(() => adminMenus.filter(m => {
  if (demo && ['/admin/doctors', '/admin/users', '/admin/pets', '/admin/departments', '/admin/notices'].includes(m.to)) return false
  if (demo && store.isAdmin && !store.isClinicAdmin && m.to === '/admin/schedule') return false
  if (store.isClinicAdmin && ['/admin/records', '/admin/consult-records'].includes(m.to)) return false
  return !m.roles || m.roles.includes(store.role)
}))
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
    <el-drawer v-if="mobile" v-model="drawer" class="nav-drawer" title="后台导航" :with-header="false"
               direction="ltr" size="min(260px, 80vw)" destroy-on-close>
      <AdminSidebar :menus="menus" :active="active" @select="drawer = false" />
    </el-drawer>
    <AdminSidebar v-else :menus="menus" :active="active" :collapsed="collapsed" />

    <div class="main" :inert="mobile && drawer">
      <header class="top">
        <el-button text class="fold" :aria-label="mobile || collapsed ? '展开导航' : '收起导航'" :aria-expanded="mobile ? drawer : !collapsed" @click="toggleNavigation">
          <el-icon :size="18"><Expand v-if="collapsed" /><Fold v-else /></el-icon>
        </el-button>
        <el-breadcrumb class="crumb" aria-label="面包屑">
          <el-breadcrumb-item v-if="detail?.parent" :to="detail.parent">{{ parentLabel }}</el-breadcrumb-item>
          <el-breadcrumb-item><b>{{ crumb }}</b></el-breadcrumb-item>
        </el-breadcrumb>
        <DemoMenu v-if="demo" />
        <el-dropdown v-else trigger="click">
          <el-button class="me pc-control">
            <el-avatar :size="28" :src="$imageUrl(store.user?.avatar)">{{ store.name.slice(0, 1) }}</el-avatar>
            <span>
              <b>{{ store.name }} {{ store.user?.departmentName }}</b>
              <i>
                <StatusChip tone="plain">{{ store.isClinicAdmin ? '院区前台' : store.isAdmin ? '管理员' : '医生' }}</StatusChip>
              </i>
            </span>
          </el-button>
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

.shell :deep(.nav-drawer .el-drawer__body) { padding: 0; }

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
.crumb :deep(.el-breadcrumb__inner.is-link) { color: var(--color-muted); font-size: 13px; }
@media (max-width: 700px) {
  .consult-shell .fold { display: none; }
  .consult-shell .top { padding-left: 14px; }
}
@media (min-width: 1024px) {
  .consult-shell .body { display: flex; padding: 0; }
  .consult-shell .body > :last-child { flex: 1; min-width: 0; }
}
@media (max-width: 767px) {
  .admin-shell .top .fold { display: inline-flex; }
  .admin-shell .body { padding: 12px; }
}
</style>
