<script setup lang="ts">
import 'element-plus/es/components/message/style/css'
import { currentDemo } from '@/utils/demoPreset'
import brandLogo from '@/assets/logo.svg'
import { BRAND } from '@/brand.ts'
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ChatDotRound, HomeFilled, Search, User } from '@element-plus/icons-vue'
import { consultUnread } from '@/api/user'
import { useUserStore } from '@/stores/client'

interface NavTab {
  to: string
  label: string
  icon: typeof User
  badge?: boolean
}

const demo = currentDemo()
const DemoMenu = defineAsyncComponent(() => import('@/components/DemoMenu.vue'))
const store = useUserStore()
const route = useRoute()
const ClientAccountMenu = defineAsyncComponent(() => import('./ClientAccountMenu.vue'))
const focused = computed(() => ['book', 'consultNew', 'review'].includes(String(route.name)))
const isConsultRoom = computed(() => route.name === 'consultRoom')
const viewKey = computed(() => route.query.serviceMode === 'ONLINE'
  ? route.path + '-online'
  : Object.keys(route.params).length ? route.path : undefined)
const unread = ref(0)
let timer: ReturnType<typeof setInterval> | null = null

const tabs: readonly NavTab[] = [
  { to: '/', label: '首页', icon: HomeFilled },
  { to: '/doctors', label: '找医生', icon: Search },
  { to: '/consult', label: '问诊', icon: ChatDotRound, badge: true },
  { to: '/me', label: '我的', icon: User }
]

const activeTab = computed(() => {
  const path = route.path
  if (path === '/' || /^\/notices?(\/|$)/.test(path)) return 0
  if (/^\/(doctors?|book)(\/|$)/.test(path)) return 1
  if (/^\/consult(\/|$)/.test(path)) return 2
  if (/^\/(me|order|record|review)(\/|$)/.test(path)) return 3
  return -1
})

async function pollUnread(): Promise<void> {
  if (!store.logged) {
    unread.value = 0
    return
  }
  try {
    unread.value = (await consultUnread()) || 0
  } catch {
    // 原因: 401 重登由 http 请求层统一处理，轮询角标忽略异常避免打扰用户
  }
}

function loop(on: boolean): void {
  if (timer !== null) clearInterval(timer)
  const visible = typeof document === 'undefined' || !document.hidden
  timer = on && visible ? setInterval(() => { void pollUnread() }, 30000) : null
}

watch(() => store.logged, on => {
  void pollUnread()
  loop(on)
}, { immediate: true })

// 原因: 进入问诊或个人中心路由时主动拉取未读数，确保底栏角标与服务端状态一致
watch(() => route.path, (p, previous) => {
  if (previous.startsWith('/consult/') || p.startsWith('/consult') || p.startsWith('/me')) void pollUnread()
})

function onVisibilityChange(): void {
  if (document.hidden) {
    loop(false)
    return
  }
  loop(store.logged)
  if (store.logged) void pollUnread()
}

onMounted(() => {
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onBeforeUnmount(() => {
  if (timer !== null) clearInterval(timer)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})

watch([unread, () => route.fullPath], () => {
  const heading = document.title.replace(/^\(\d+\) /, '')
  document.title = unread.value ? '(' + unread.value + ') ' + heading : heading
}, { flush: 'post' })
</script>

<template>
  <div class="shell client-shell" :class="{ 'chat-shell': isConsultRoom, 'focused-shell': focused }">
    <a class="skip-link sr-only" href="#main-content">跳到主内容</a>
    <header v-if="!isConsultRoom" class="top">
      <router-link to="/" class="brand" :aria-label="BRAND.fullName + '，返回首页'">
        <img class="logo" :src="brandLogo" width="32" height="32" alt="" />
        <span class="txt">
          <b>{{ BRAND.name }}</b>
          <i>{{ BRAND.tagline }}</i>
        </span>
      </router-link>
      <div class="who">
        <DemoMenu v-if="demo" />
        <ClientAccountMenu v-else-if="store.logged" />
        <a v-if="!demo && !store.logged" class="entry" href="/demo/">体验系统</a>
        <router-link v-if="!demo && !store.logged" :to="{ path: '/login', query: { redirect: route.path === '/' ? undefined : route.fullPath } }"
                     custom v-slot="{ href, navigate }">
          <el-button tag="a" type="primary" size="small" :href="href" @click="navigate">登录</el-button>
        </router-link>
      </div>
    </header>

    <main id="main-content" class="body" tabindex="-1">
      <router-view :key="viewKey" />
    </main>

    <nav v-if="!isConsultRoom && !focused" class="tabs" aria-label="主导航" :style="{ '--active-tab': activeTab }">
      <span v-if="activeTab >= 0" class="tab-indicator" aria-hidden="true" />
      <router-link
        v-for="(t, index) in tabs"
        :key="t.to"
        :to="t.to"
        class="tab"
        :class="{ on: activeTab === index }"
        :aria-current="activeTab === index ? 'page' : undefined"
      >
        <span class="ico">
          <el-badge :value="unread" :hidden="!t.badge || !unread" :max="99">
            <el-icon :size="24"><component :is="t.icon" /></el-icon>
          </el-badge>
        </span>
        <span>{{ t.label }}</span>
      </router-link>
    </nav>
  </div>
</template>

<style scoped>
.shell {
  min-height: 100%;
  display: flex;
  flex-direction: column;
}

/* 顶栏与正文共用一条内容栏：760 列再让出 --page-margin（16px），得到 728px 的内容盒。
   之前这里写死 (100% - 720px)，正文却按 .pc-narrow 的 16px 留白排到 728，左边缘差 4px；
   首页又用 20px 留白（720），三处各差一点。统一成一条公式后，顶栏、正文、底栏左边缘重合。 */
.top {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 60px;
  padding: 10px max(var(--page-margin), calc((100% - var(--content-width)) / 2 + var(--page-margin)));
  background: var(--color-canvas);
  border-bottom: 1px solid var(--color-hairline);
}

.who { display: flex; flex-shrink: 0; align-items: center; gap: 14px; }
.entry { display: inline-flex; align-items: center; min-height: 44px; font-size: 14px; color: var(--color-ink); }
.entry:hover { text-decoration: underline; }

.brand {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

/* 品牌图形使用独立 SVG，文字保留原有排版。 */
.logo {
  display: block;
  flex-shrink: 0;
  width: 32px;
  height: 32px;
}

.txt {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.brand b {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.brand i {
  font-style: normal;
  font-size: 13px;
  line-height: 1.3;
  color: var(--color-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 为底栏和设备安全区预留空间。 */
.body {
  flex: 1;
  padding-bottom: calc(var(--tab-bar-height) + env(safe-area-inset-bottom) + 8px);
}
.focused-shell .body { --tab-bar-height: 0px; padding-bottom: 8px; }
.chat-shell .body { padding-bottom: 0; }

/* 指示块在四个等宽入口之间移动，业务路由无需等待动画。
   底栏是浮动面板，宽度取内容盒（760 - 2 × 16 = 728），白底边缘与正文卡片对齐；
   之前用满 --content-width，白底比卡片两边各宽 16px。 */
.tabs {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 30;
  display: flex;
  max-width: calc(var(--content-width) - var(--page-margin) * 2);
  margin: 0 auto;
  background: var(--color-canvas);
  border-top: 1px solid var(--color-hairline);
  padding-bottom: env(safe-area-inset-bottom);
}

.tab {
  position: relative;
  z-index: 1;
  flex: 1;
  min-width: 0;
  min-height: var(--tab-bar-height);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 4px 0;
  border: 0;
  background: none;
  color: var(--color-muted);
  font-size: var(--font-label);
  line-height: 20px;
  font-weight: 600;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: color .2s var(--ease);
}

.tab-indicator {
  position: absolute;
  inset: 8px auto auto 0;
  width: 25%;
  height: 28px;
  pointer-events: none;
  transform: translateX(calc(var(--active-tab) * 100%));
  transition: transform .28s var(--ease);
}
.tab-indicator::after {
  content: '';
  display: block;
  width: 52px;
  height: 100%;
  margin: auto;
  border-radius: var(--radius-full);
  background: var(--color-primary-soft);
}

.ico {
  display: grid;
  place-items: center;
  width: min(56px, 100%);
  height: 24px;
  border-radius: var(--radius-full);
  transition: transform .2s var(--ease);
}

.tab.on {
  color: var(--color-action);
}

.tab.on .ico {
  transform: translateY(-2px);
}
.tab:active .ico { transform: scale(.92); }
.tab:focus-visible { outline: 2px solid var(--color-ink); outline-offset: -4px; border-radius: var(--radius-sm); }
@media (max-width: 359px) {
  /* 留白已由 --page-margin 的下限接管，这里只剩挤不下时的间距收紧 */
  .top { gap: 8px; }
  .brand b { font-size: 14px; }
}
/* 200% 放大阅读下产品名与副标题会折行，顶栏只剩 logo（链接仍有可访问名称） */
@media (max-width: 279px) {
  .brand .txt { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .tab, .ico, .tab-indicator { transition: none; }
}
@media print {
  .client-shell .top, .client-shell .tabs { display: none; }
  .client-shell .body { padding: 0; }
}
</style>
