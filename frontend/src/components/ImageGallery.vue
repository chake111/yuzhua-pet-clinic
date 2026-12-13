<script setup lang="ts">
import { computed } from 'vue'
import { PictureFilled, ZoomIn } from '@element-plus/icons-vue'
import { openImageViewer } from '@/utils/imageViewer'
import { buildPreviewPayload, normalizeGalleryImages } from '@/utils/imageGalleryState'

const props = withDefaults(defineProps<{
  urls?: string | readonly string[]
  size?: number
  gap?: number
  label?: string
  previewOwner?: string | symbol | null
  captions?: readonly string[]
}>(), {
  urls: '',
  size: 88,
  gap: 8,
  label: '',
  previewOwner: null,
  captions: () => []
})

const list = computed(() => normalizeGalleryImages(props.urls))

const boxStyle = computed(() => ({ width: `${props.size}px`, height: `${props.size}px` }))
const gapStyle = computed(() => ({ gap: `${props.gap}px` }))

function open(i: number): void {
  const payload = buildPreviewPayload(list.value, i, props.previewOwner, props.label, props.captions)
  openImageViewer(payload.urls, payload.index, payload.options)
}
</script>

<template>
  <div v-if="list.length" class="gal" :style="gapStyle">
    <el-button v-for="(u, i) in list" :key="`${u}-${i}`" class="th pc-control" :style="boxStyle"
            :aria-label="`放大查看第 ${i + 1} 张，共 ${list.length} 张`" @click="open(i)">
      <el-image :src="$imageUrl(u)" fit="cover" class="pic" loading="lazy" :alt="`${label || '图片'}第 ${i + 1} 张`">
        <template #error>
          <div class="bad"><el-icon :size="18"><PictureFilled /></el-icon></div>
        </template>
      </el-image>
      <span class="hov"><el-icon :size="18"><ZoomIn /></el-icon></span>
    </el-button>
  </div>
</template>

<style scoped>
.gal { display: flex; flex-wrap: wrap; }
.th {
  position: relative; padding: 0; border: none; background: none;
  border-radius: var(--radius-sm); cursor: zoom-in;
}
.th:focus-visible { outline: 2px solid var(--color-ink); outline-offset: 2px; }
.pic { width: 100%; height: 100%; border-radius: var(--radius-sm); display: block; }
.hov {
  position: absolute; inset: 0; border-radius: var(--radius-sm); display: grid; place-items: center;
  background: var(--color-overlay-soft); color: #fff; opacity: 0; transition: opacity .15s var(--ease);
  pointer-events: none;
}
.th:focus-visible .hov { opacity: 1; }
@media (hover: hover) and (pointer: fine) {
  .th:hover .hov { opacity: 1; }
}
.bad {
  width: 100%; height: 100%; border-radius: var(--radius-sm); display: grid; place-items: center;
  background: var(--color-surface-soft); color: var(--color-muted);
}
</style>
