<script setup lang="ts">
import { useNetworkStatus } from '@/composables/useNetworkStatus'
defineProps<{ message?: string; retrying?: boolean }>()
const online = useNetworkStatus()
defineEmits<{ retry: [] }>()
</script>

<template>
  <section class="load-failure pc-card" role="alert">
    <p>{{ online ? message || '暂时无法加载，请稍后重试' : '网络已断开，请检查网络连接' }}</p>
    <button type="button" :disabled="retrying" class="el-button" @click="$emit('retry')"><span>{{ retrying ? '正在重试…' : '重新加载' }}</span></button>
  </section>
</template>

<style scoped>
.load-failure { margin: 16px 0; padding: 20px 16px; text-align: center; }
p { margin: 0 0 12px; color: var(--color-muted); font-size: 14px; line-height: 1.6; }
</style>
