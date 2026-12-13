<script setup lang="ts">
import { computed, useId } from 'vue'
import { area, chooseArea, clinicId, locate, mode, type Clinic } from '@/composables/nearby'

const { clinics } = defineProps<{ clinics: Clinic[]; failed: boolean }>()
defineEmits<{ done: []; retry: [] }>()

const id = useId()
const areas = computed(() => [...new Set(clinics.map(c => c.area))])
const options = computed(() => clinics.filter(c => !area.value || c.area === area.value))
</script>

<template>
  <div class="controls">
    <label :for="id + '-area'">优先区域</label>
    <el-select :id="id + '-area'" aria-label="优先区域" :model-value="area" :teleported="false"
               :empty-values="[null, undefined]" @change="chooseArea($event)">
      <el-option label="全部区域" value="" />
      <el-option v-for="name in areas" :key="name" :value="name" :label="'优先' + name" />
    </el-select>
    <label :for="id + '-clinic'">到诊院区</label>
    <el-select :id="id + '-clinic'" aria-label="到诊院区" :model-value="clinicId ?? ''" :teleported="false"
               :empty-values="[null, undefined]" @change="chooseArea(area, $event || undefined)">
      <el-option label="全部院区" value="" />
      <el-option v-for="c in options" :key="c.id" :value="c.id" :label="c.name" />
    </el-select>
    <div v-if="mode === 'denied' || mode === 'unavailable'" class="pc-muted" role="status">
      {{ mode === 'denied' ? '定位权限已关闭，可手选院区或在浏览器网站设置中开启' : '暂时无法定位，可手选院区或重试' }}
    </div>
    <el-button link :disabled="mode === 'pending'" @click="locate(true)">
      {{ mode === 'pending' ? '定位中…' : '重新定位' }}
    </el-button>
    <el-button class="done" @click="$emit('done')">完成</el-button>
    <el-button v-if="failed" link class="retry" @click="$emit('retry')">重试加载院区</el-button>
  </div>
</template>

<style scoped>
.controls { display: grid; align-items: center; grid-template-columns: auto minmax(0, 1fr); gap: 12px; }
.controls :deep(.el-select__wrapper) { min-height: 44px; border-radius: var(--radius-md); }
.controls .el-button { margin-left: 0; }
.controls .done { justify-self: end; padding-inline: 20px; color: var(--color-canvas); background: var(--color-ink); border-radius: var(--radius-md); }
.controls :is(.pc-muted, .retry) { grid-column: 1 / -1; }
</style>
