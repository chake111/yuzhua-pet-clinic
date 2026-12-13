<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { PictureFilled } from '@element-plus/icons-vue'
import { closeImageViewer, imageViewer, onViewerSwitch } from '@/utils/imageViewer'

const multi = computed(() => imageViewer.urls.length > 1)
const caption = computed(() => imageViewer.captions[imageViewer.index])
const hint = computed(() =>
  [multi.value ? `${imageViewer.index + 1} / ${imageViewer.urls.length}` : '', caption.value]
    .filter(Boolean)
    .join(' ')
)
const fileName = (src: unknown): string => (typeof src === 'string' ? src.split('/').pop() || '未知文件' : '未知文件')

// 原因: el-image-viewer 的 img 不支持透传 alt 属性，打开与切图后需手动补写语义 alt
const altText = computed(() => {
  const name = caption.value || imageViewer.title || '图片'
  return multi.value ? `${name}（第 ${imageViewer.index + 1} 张，共 ${imageViewer.urls.length} 张）` : name
})

const viewerKey = ref(0)
let startX = 0
let startY = 0
let distance = 0
let lastTap = 0
let scaled = false
const active = computed(() => imageViewer.open && !imageViewer.suspended)
function action(index: number) {
  document.querySelectorAll<HTMLElement>('.el-image-viewer__actions .el-icon')[index]?.click()
  if (index < 2) scaled = true
}
function reset() {
  viewerKey.value++
  scaled = false
}
function keydown(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
  switch (event.key.toLowerCase()) {
    case '-': action(0); break
    case '=':
    case '+': action(1); break
    case '0': reset(); break
    case 'r': action(4); break
    default: return
  }
  event.preventDefault()
}
function gap(touches: TouchList) {
  const [a, b] = [touches[0], touches[1]]
  return a && b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0
}
function start(event: TouchEvent) {
  const t = event.touches[0]
  if (!t) return
  startX = t.clientX
  startY = t.clientY
  distance = gap(event.touches)
}
function move(event: TouchEvent) {
  if (!distance || event.touches.length !== 2) return
  event.preventDefault()
  const next = gap(event.touches)
  if (Math.abs(next - distance) < 15) return
  action(next > distance ? 1 : 0)
  distance = next
}
function zoomTap() {
  if (scaled) return reset()
  for (let i = 0; i < 5; i++) action(1)
}
function end(event: TouchEvent) {
  const t = event.changedTouches[0]
  if (distance || !t || event.touches.length || !(event.target instanceof HTMLImageElement)) return
  const dx = t.clientX - startX
  const dy = t.clientY - startY
  if (!scaled && multi.value && Math.abs(dx) > Math.max(55, Math.abs(dy) * 2)) {
    document.querySelector<HTMLElement>('.el-image-viewer__' + (dx < 0 ? 'next' : 'prev'))?.click()
  } else if (Math.hypot(dx, dy) < 12) {
    if (Date.now() - lastTap < 320) zoomTap()
    lastTap = Date.now()
  }
}
function detach() {
  window.removeEventListener('keydown', keydown)
  document.removeEventListener('touchstart', start)
  document.removeEventListener('touchmove', move)
  document.removeEventListener('touchend', end)
}
watch(active, enabled => {
  detach()
  scaled = false
  if (!enabled) return
  window.addEventListener('keydown', keydown)
  document.addEventListener('touchstart', start, { passive: true })
  document.addEventListener('touchmove', move, { passive: false })
  document.addEventListener('touchend', end)
}, { immediate: true })
onBeforeUnmount(detach)
watch([active, viewerKey, () => imageViewer.index], async () => {
  await nextTick()
  scaled = false
  document.querySelectorAll('.el-image-viewer__img')[imageViewer.index]?.setAttribute('alt', altText.value)
}, { immediate: true })
</script>

<template>
  <el-image-viewer v-if="active" :key="viewerKey"
                   :url-list="imageViewer.urls.map($imageUrl)" :initial-index="imageViewer.index"
                   :infinite="multi" :zoom-rate="1.15" :max-scale="7" :min-scale="0.3"
                   teleported hide-on-click-modal
                   @close="closeImageViewer" @switch="onViewerSwitch">
    <template #viewer-error="{ src }">
      <div class="failed">
        <el-icon :size="36"><PictureFilled /></el-icon>
        <b>这张图没能加载出来</b>
        <p class="file">{{ fileName(src) }}</p>
        <span class="tip">{{ imageViewer.errorHint || '请检查网络或稍后重新打开图片' }}</span>
      </div>
    </template>

    <div v-if="imageViewer.title || hint" class="cap" aria-live="polite">
      <b v-if="imageViewer.title">{{ imageViewer.title }}</b>
      <span v-if="hint">{{ hint }}</span>
    </div>
  </el-image-viewer>
</template>

<style scoped>
:global(.el-image-viewer__canvas) { touch-action: none; }
/* 顶栏留给关闭按钮，说明放左上角；pointer-events 关掉，别挡住拖图 */
.cap {
  position: absolute; top: 28px; left: 32px; max-width: 58%;
  display: flex; flex-direction: column; gap: 2px; pointer-events: none;
  padding: 8px 16px; border-radius: var(--radius-sm); background: var(--color-overlay-soft);
  color: #fff; font-size: 13px; line-height: 1.6;
}
.cap b { font-size: 14px; font-weight: 600; }
.cap span { opacity: .82; }
.failed {
  max-width: 420px; margin: 0 24px; padding: 26px 28px; text-align: center;
  display: flex; flex-direction: column; gap: 8px; align-items: center;
  background: rgb(0 0 0 / 72%); color: #fff; border-radius: var(--radius-lg); /* 失败卡：夹在 scrim-strong 与 scrim 之间的一档，暂留字面值 */
}
.failed b { font-size: 16px; font-weight: 600; }
.failed .file {
  margin: 0; font-size: 13px; opacity: .72; word-break: break-all;
  font-family: ui-monospace, Menlo, Consolas, monospace;
}
.failed .tip { font-size: 13px; line-height: 1.7; opacity: .62; }
</style>
