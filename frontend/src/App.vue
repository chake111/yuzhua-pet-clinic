<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import RouteProgressBar from '@/components/RouteProgressBar.vue'
import { imageViewer } from '@/utils/imageViewer'

const ImageViewerHost = defineAsyncComponent(() => import('@/components/ImageViewerHost.vue'))
</script>

<template>
  <RouteProgressBar />
  <router-view />
  <!-- 原因: 图片查看器挂在路由外并异步按需加载，避免占首屏包且切页时不中断预览 -->
  <ImageViewerHost v-if="imageViewer.open" />
</template>
