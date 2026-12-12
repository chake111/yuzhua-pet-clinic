<script setup lang="ts">
import { routeProgressActive } from '@/utils/routeProgress'
</script>

<template>
  <span class="sr-only" role="status">{{ routeProgressActive ? '正在加载页面' : '' }}</span>
  <div class="route-progress" :class="{ 'is-active': routeProgressActive }" aria-hidden="true">
    <span class="route-progress__bar" />
  </div>
</template>

<style scoped>
.route-progress {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  pointer-events: none;
  z-index: 1500;
  overflow: hidden;
  opacity: 0;
  transition: opacity .15s var(--ease) 0ms;
}

.route-progress.is-active {
  opacity: 1;
  transition: opacity .15s var(--ease) 150ms;
}

.route-progress__bar {
  display: block;
  width: 40%;
  height: 100%;
  background: var(--color-ink);
  transform: translateX(-100%);
}

.route-progress.is-active .route-progress__bar {
  animation: route-progress-slide 1.1s var(--ease) infinite;
}

@keyframes route-progress-slide {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(350%); }
}

@media (prefers-reduced-motion: reduce) {
  .route-progress,
  .route-progress.is-active {
    transition: none;
  }

  .route-progress__bar,
  .route-progress.is-active .route-progress__bar {
    width: 100%;
    transform: none;
    animation: none;
  }
}
</style>
