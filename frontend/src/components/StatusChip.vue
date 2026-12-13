<script setup lang="ts">
withDefaults(defineProps<{
  tone?: string
  size?: 'md' | 'lg'
}>(), {
  tone: 'plain',
  size: 'md'
})
</script>

<template>
  <el-tag class="chip" :class="[`t-${tone}`, `s-${size}`]">
    <i v-if="tone !== 'plain'" class="dot" aria-hidden="true" />
    <slot />
  </el-tag>
</template>

<style scoped>
.chip {
  display: inline-flex;
  box-sizing: border-box;
  align-items: center;
  justify-content: center;
  vertical-align: middle;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  border: 1px solid color-mix(in srgb, currentColor 14%, transparent);
  border-radius: var(--radius-xs);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.35;
  white-space: nowrap;
}

.chip :deep(.el-tag__content) { display: contents; }

.s-lg {
  height: 28px;
  padding: 0 12px;
  font-size: 13px;
}

.dot {
  flex: none;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
}

.t-plain {
  border-radius: var(--radius-full);
  border: 1px solid var(--color-hairline);
  background: var(--color-canvas);
  color: var(--color-muted);
  font-weight: 400;
}

.t-ongoing {
  background: var(--color-ongoing-soft);
  color: var(--color-ongoing);
}

.t-success {
  background: var(--color-success-soft);
  color: var(--color-success);
}

.t-warning {
  background: var(--color-warning-soft);
  color: var(--color-warning);
}

.t-danger {
  background: var(--color-danger-soft);
  color: var(--color-danger-text);
}

.t-terminated {
  background: var(--color-terminated-soft);
  color: var(--color-terminated);
}
</style>
