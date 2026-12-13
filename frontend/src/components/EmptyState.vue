<script setup lang="ts">
import emptyDog from '@/assets/empty-dog.webp'

withDefaults(
  defineProps<{
    description?: string
    size?: 'default' | 'compact'
  }>(),
  {
    description: '暂无数据',
    size: 'default'
  }
)
</script>

<template>
  <el-empty class="empty-state" :class="{ 'empty-state--compact': size === 'compact' }">
    <template #image>
      <div class="empty-state__scene" aria-hidden="true">
        <span class="empty-state__ground" />
        <div class="empty-state__slot">
          <span class="empty-state__bar empty-state__bar--lead" />
          <span class="empty-state__bar empty-state__bar--full" />
          <span class="empty-state__bar empty-state__bar--short" />
        </div>
        <img
          class="empty-state__dog"
          :src="emptyDog"
          width="206"
          height="320"
          alt=""
          decoding="async"
        />
      </div>
    </template>
    <template #description><slot name="description"><p>{{ description }}</p></slot></template>
    <template v-if="$slots.default" #default><slot /></template>
  </el-empty>
</template>

<style scoped>
.empty-state {
  --empty-size: 112px;
  --el-empty-image-width: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 32px 16px;
}

.empty-state--compact {
  --empty-size: 68px;
  padding: 18px 12px;
}

.empty-state__scene {
  position: relative;
  font-size: var(--empty-size);
  width: 1.38em;
  height: 1.04em;
  transform: translateX(0.04em);
  user-select: none;
  pointer-events: none;
}

.empty-state__ground {
  position: absolute;
  left: 0.04em;
  bottom: 0;
  width: 1.28em;
  height: 0.09em;
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgb(66 47 32 / 9%) 0%, rgb(66 47 32 / 0%) 72%);
}

.empty-state__dog {
  position: absolute;
  left: 0;
  top: 0;
  width: 0.644em;
  height: 1em;
  object-fit: contain;
  z-index: 2;
  display: block;
}

.empty-state__slot {
  position: absolute;
  left: 0.51em;
  top: 0.35em;
  width: 0.84em;
  height: 0.46em;
  z-index: 1;
  border-radius: 0.085em;
  border: 1.5px dashed #cfc5ba;
  background: #faf8f5;
  padding: 0.1em 0.11em 0.09em 0.19em;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 0.06em;
}

.empty-state--compact .empty-state__slot {
  border-width: 1.25px;
}

.empty-state__bar {
  height: 0.05em;
  border-radius: 999px;
  background: #e6dfd6;
}

.empty-state__bar--lead {
  width: 68%;
  background: #ddd4c9;
}

.empty-state__bar--full {
  width: 92%;
}

.empty-state__bar--short {
  width: 50%;
}

:deep(.el-empty__description) {
  margin-top: 14px;
}

.empty-state--compact :deep(.el-empty__description) {
  margin-top: 10px;
}

:where(.empty-state) :deep(.el-empty__description) p {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  color: var(--color-muted);
}

:where(.empty-state--compact) :deep(.el-empty__description) p {
  font-size: 13px;
}

:deep(.el-empty__bottom) {
  margin-top: 14px;
}

.empty-state--compact :deep(.el-empty__bottom) {
  margin-top: 10px;
}
</style>
