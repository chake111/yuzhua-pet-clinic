<script setup lang="ts">
import { useNetworkStatus } from '@/composables/useNetworkStatus'
import { expireDrafts } from '@/utils/drafts'
import { toast } from '@/utils/toast'
import { watch, defineAsyncComponent, onBeforeUnmount } from 'vue'
import RouteProgressBar from '@/components/RouteProgressBar.vue'
import { imageViewer } from '@/utils/imageViewer'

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
  <router-view />
  <ImageViewerHost v-if="imageViewer.open" />
</template>
