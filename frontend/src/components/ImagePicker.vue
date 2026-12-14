<script setup lang="ts">
import { currentDemo } from '@/utils/demoPreset'
import { ref } from 'vue'
import type { UploadFile, UploadInstance } from 'element-plus'

defineProps<{ multiple?: boolean; disabled?: boolean }>()
const emit = defineEmits<{ pick: [file: File] }>()
const uploader = ref<UploadInstance>()

// 原因: 文件交给业务队列处理，避免组件保留第二份列表或发起额外请求。
function pick(file: UploadFile) {
  uploader.value?.clearFiles()
  if (file.raw) emit('pick', file.raw)
}
</script>

<template>
  <el-upload v-if="!currentDemo()" ref="uploader" :auto-upload="false" :show-file-list="false" :multiple="multiple"
             :disabled="disabled" accept="image/jpeg,image/png,image/webp,image/gif" :on-change="pick">
    <slot />
  </el-upload>
</template>
