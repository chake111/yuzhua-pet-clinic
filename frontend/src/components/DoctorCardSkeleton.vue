<script setup lang="ts">
withDefaults(defineProps<{
  singleColumn?: boolean
}>(), {
  singleColumn: false
})
</script>

<template>
  <div class="sk-doc-grid" :class="{ 'sk-doc-grid--single': singleColumn }" aria-hidden="true">
    <div v-for="i in 6" :key="i" class="pc-card sk-card sk-doc">
      <div class="sk-row">
        <el-skeleton-item variant="circle" class="sk sk-circle sk-doc-ava" />
        <div class="sk-doc-meta">
          <el-skeleton-item class="sk sk-line sk-w-45" />
          <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-65" />
        </div>
        <el-skeleton-item class="sk sk-doc-fee" />
      </div>
      <div class="sk-doc-tags">
        <el-skeleton-item class="sk sk-pill sk-doc-tag-a" />
        <el-skeleton-item class="sk sk-pill sk-doc-tag-b" />
        <el-skeleton-item class="sk sk-pill sk-doc-tag-c" />
      </div>
      <div class="sk-doc-foot">
        <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-45" />
        <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-25" />
      </div>
      <el-skeleton-item variant="button" class="sk sk-btn" />
    </div>
  </div>
</template>

<style scoped>
.sk-doc-grid {
  grid-column: 1 / -1;
  display: grid;
  gap: 12px;
}

.sk-doc:nth-child(n + 4) {
  display: none;
}

.sk-doc-ava {
  width: 52px;
  height: 52px;
}

.sk-doc-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sk-doc-fee {
  width: 56px;
  height: 34px;
  flex-shrink: 0;
}

.sk-doc-tags {
  display: flex;
  gap: 8px;
}

.sk-doc-tag-a { width: 68px; }
.sk-doc-tag-b { width: 54px; }
.sk-doc-tag-c { width: 64px; }

.sk-doc-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--color-hairline-soft);
}

@media (min-width: 640px) {
  .sk-doc-grid:not(.sk-doc-grid--single) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .sk-doc-grid:not(.sk-doc-grid--single) .sk-doc:nth-child(n + 4) {
    display: flex;
  }
}
</style>
