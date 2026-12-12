<script setup lang="ts">
import { useNetworkStatus } from '@/composables/useNetworkStatus'
import { toast } from '@/utils/toast'
import { watch, defineAsyncComponent } from 'vue'
import RouteProgressBar from '@/components/RouteProgressBar.vue'
import { imageViewer } from '@/utils/imageViewer'

const online = useNetworkStatus()
watch(online, value => { if (value) toast.info('网络已恢复') })
const ImageViewerHost = defineAsyncComponent(() => import('@/components/ImageViewerHost.vue'))
</script>

<template>
  <RouteProgressBar />
  <div v-if="!online" role="alert" class="pc-offline-bar">网络已断开，请检查网络连接</div>
  <router-view />
  <!-- 原因: 图片查看器挂在路由外并异步按需加载，避免占首屏包且切页时不中断预览 -->
  <ImageViewerHost v-if="imageViewer.open" />
</template>
