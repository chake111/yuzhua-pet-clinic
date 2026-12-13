<script setup lang="ts">
import { useNetworkStatus } from '@/composables/useNetworkStatus'
import { expireDrafts } from '@/utils/drafts'
import { toast } from '@/utils/toast'
import { computed, ref, watch, defineAsyncComponent, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { useAdminStore } from '@/stores/admin'
import { useUserStore } from '@/stores/client'
import RouteProgressBar from '@/components/RouteProgressBar.vue'
import { imageViewer } from '@/utils/imageViewer'

declare global {
  interface Window { __YZ_SPACE__?: Promise<{ enabled: boolean; id: number } | null> }
}
const route = useRoute()
const demo = ref(false)
const switching = ref(false)
const ready = ref(!window.__YZ_SPACE__)
const failed = ref(false)
const choose = computed(() => demo.value && ['/admin/login', '/doctor/login', '/login', '/register'].includes(route.path))
const DemoSwitcher = defineAsyncComponent(() => import('@/components/DemoSwitcher.vue'))
const admin = useAdminStore()
const client = useUserStore()
void window.__YZ_SPACE__?.then(space => {
  if (!space) {
    failed.value = true
    return
  }
  demo.value = space.enabled
  const key = space.enabled ? String(space.id) : null
  if (localStorage.getItem('yz-space') !== key) {
    admin.logout()
    client.logout()
    if (key) localStorage.setItem('yz-space', key)
    else localStorage.removeItem('yz-space')
  }
  ready.value = true
})

expireDrafts()
document.addEventListener('visibilitychange', expireDrafts)
onBeforeUnmount(() => document.removeEventListener('visibilitychange', expireDrafts))
const online = useNetworkStatus()
watch(online, value => { if (value) toast.info('网络已恢复') })
const ImageViewerHost = defineAsyncComponent(() => import('@/components/ImageViewerHost.vue'))
</script>

<template>
  <RouteProgressBar />
  <div v-if="!online" role="alert" class="pc-offline-bar">网络已断开，请检查网络连接</div>
  <p v-if="failed" role="alert">暂时无法进入，请稍后<a href="/">重新尝试</a>。</p>
  <router-view v-if="ready && !choose && !switching" :key="demo ? (admin.user?.id ?? client.user?.id) + '-' + admin.role : undefined" />
  <DemoSwitcher v-if="demo" :choose="choose" @switching="switching = $event" />
  <!-- 原因: 图片查看器挂在路由外并异步按需加载，避免占首屏包且切页时不中断预览 -->
  <ImageViewerHost v-if="imageViewer.open" />
</template>
