<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { currentDemo } from '@/utils/demoPreset'
import { ElMessage } from 'element-plus'
import { Close, Loading, PictureFilled, Plus } from '@element-plus/icons-vue'
import { prepareImage, imageError } from '@/utils/imagePreprocess'
import { uploadFile, type Purpose } from '@/api/common'
import type { AuthKind } from '@/api/types'
import ImagePicker from './ImagePicker.vue'
import { openImageViewer } from '@/utils/imageViewer'

const props = withDefaults(defineProps<{
  modelValue?: string
  max?: number
  label?: string
  // 原因: /common/upload 不在 /admin 前缀下且同时接受双端 token，后台必须显式传入 'admin'
  kind?: AuthKind
  purpose?: Purpose
  clinicId?: number | null
}>(), {
  modelValue: '',
  max: 6,
  label: '已上传的图片',
  kind: 'client'
})
const emit = defineEmits<{ 'update:modelValue': [value: string]; pending: [value: boolean] }>()
type Item = { url: string; local?: string; file?: File; state: 'queued' | 'upload' | 'done' | 'failed' }
const items = ref<Item[]>([])
const urls = computed(() => items.value.map(row => row.url || row.local || ''))
let active = 0

function release(row: Item) {
  if (row.local) URL.revokeObjectURL(row.local)
  row.local = undefined
}
function reset() {
  items.value.forEach(release)
  items.value = []
  emit('pending', false)
}
function completed() {
  return items.value.map(row => row.url).filter(Boolean).join(',')
}
watch(() => props.modelValue, value => {
  if (value === completed()) return
  reset()
  items.value = (value || '').split(',').filter(Boolean).map(url => ({ url, state: 'done' }))
}, { immediate: true })
onBeforeUnmount(reset)

function publish() {
  emit('pending', items.value.some(row => row.state !== 'done'))
  if (completed() !== props.modelValue) emit('update:modelValue', completed())
}

async function upload(row: Item) {
  active++
  row.state = 'upload'
  try {
    const file = await prepareImage(row.file!)
    if (!items.value.includes(row)) return
    const result = await uploadFile(file, props.kind, props.purpose, props.clinicId)
    if (!items.value.includes(row)) return
    row.url = result.url
    row.state = 'done'
    release(row)
    row.file = undefined
    if (props.max === 1) items.value = [row]
  } catch {
    row.state = 'failed'
  } finally {
    active--
    pump()
  }
}

function pump() {
  publish()
  for (const row of items.value) {
    if (active >= 2) break
    if (row.state === 'queued') void upload(row)
  }
}

function add(files?: FileList | File[] | null) {
  if (!files?.length) return
  const room = props.max === 1 && items.value.every(row => row.state === 'done') ? 1 : props.max - items.value.length
  if (files.length > room) ElMessage.warning('最多上传 ' + props.max + ' 张')
  for (const file of [...files].slice(0, Math.max(0, room))) {
    const error = imageError(file)
    if (error) ElMessage.warning(error)
    else items.value.push({ url: '', file, local: URL.createObjectURL(file), state: 'queued' })
  }
  pump()
}
function remove(index: number) {
  const row = items.value.splice(index, 1)[0]
  if (row) release(row)
  publish()
}
const preview = (index: number) => openImageViewer(urls.value, index, { title: props.label })
</script>

<template>
  <small v-if="currentDemo()" class="upload-note pc-muted">共享体验仅支持文字描述</small>
  <div v-else class="img-up" @dragover.prevent @drop.prevent="add($event.dataTransfer?.files)">
    <div v-for="(row, i) in items" :key="urls[i]" class="thumb" :data-state="row.state">
      <el-button class="thumb-btn pc-control" aria-label="放大查看已上传的照片" @click="preview(i)">
        <el-image :src="$imageUrl(urls[i])" fit="cover" class="pic" alt="" loading="lazy">
          <template #error>
            <div class="bad"><el-icon :size="16"><PictureFilled /></el-icon></div>
          </template>
        </el-image>
      </el-button>
      <el-button v-if="row.state === 'failed'" class="retry pc-control" @click="row.state = 'queued'; pump()">重试</el-button>
      <el-icon v-else-if="row.state !== 'done'" class="retry is-loading"><Loading /></el-icon>
      <el-button class="del pc-control" aria-label="移除这张照片" @click="remove(i)">
        <el-icon :size="12"><Close /></el-icon>
      </el-button>
    </div>
    <ImagePicker v-if="urls.length < max || (max === 1 && items[0]?.state === 'done')" :multiple="max > 1" @pick="add([$event])">
      <span class="add">
        <el-icon :size="20"><Plus /></el-icon>
        <span class="sr-only">上传照片，已选</span>
        <span>{{ urls.length }}/{{ max }}</span>
      </span>
    </ImagePicker>
    <small class="upload-note pc-muted">JPG、PNG、WebP 或 GIF，单张最多 5 MB</small>
  </div>
</template>

<style scoped>
.upload-note { flex-basis: 100%; font-size: 12px; }
.retry { position: absolute; left: 12px; bottom: 4px; background: var(--color-canvas); color: var(--color-ink); border-radius: var(--radius-sm); }
.img-up { display: flex; flex-wrap: wrap; gap: 8px; }
.thumb, .add { width: 84px; height: 84px; border-radius: var(--radius-sm); position: relative; }
.thumb-btn { display: block; width: 100%; height: 100%; padding: 0; border: 0; background: none; border-radius: var(--radius-sm); cursor: zoom-in; }
.pic { width: 100%; height: 100%; border-radius: var(--radius-sm); display: block; }
.bad {
  width: 100%; height: 100%; border-radius: var(--radius-sm); display: grid; place-items: center;
  background: var(--color-surface-soft); color: var(--color-muted);
}
/* 28px 是本组件的通用尺寸，两端一致。此前 main.css 用 body.client-mode .img-up .del
   把用户端顶到 28px、后台留在 20px，同一个组件两种外观；尺寸本来就该归组件所有。 */
.del {
  position: absolute; top: 0; right: 0; width: 28px; height: 28px; padding: 0;
  border: none; border-radius: 50%; background: var(--color-ink); color: #fff;
  cursor: pointer; display: grid; place-items: center;
}
@media (pointer: coarse) {
  .del::after { content: ''; position: absolute; inset: -8px; }
}
.add {
  padding: 0;
  border: 1px dashed var(--color-border-strong); background: var(--color-surface-soft);
  color: var(--color-muted); cursor: pointer; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 2px; font-size: 13px;
  transition: border-color .18s var(--ease), color .18s var(--ease);
}
@media (hover: hover) and (pointer: fine) {
  .add:hover { border-color: var(--color-ink); color: var(--color-ink); }
}
</style>
