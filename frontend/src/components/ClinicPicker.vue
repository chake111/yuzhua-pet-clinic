<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { area, chooseArea, clinicId, clinics, listClinics, locate, mode, useExample } from '@/composables/nearby'

const failed = ref(false)
const demo = ref(false)
void window.__YZ_SPACE__?.then(space => { demo.value = !!space?.enabled })
const open = computed(() => clinics.value.filter(c => c.status === 1))
const areas = computed(() => [...new Set(open.value.map(c => c.area))])
const options = computed(() => open.value.filter(c => !area.value || c.area === area.value))

const help = {
  initial: '可按区域或院区查找医生',
  pending: '正在定位，仍可手动选择',
  denied: '定位权限已关闭，可手选或在浏览器网站设置中允许位置访问后重新定位',
  unavailable: '暂时无法定位，可手选或重试',
  current: '按当前位置推荐，直线距离仅供参考',
  manual: '按您的选择查找，重新定位可恢复附近推荐',
  example: '使用模拟位置，距离仅供演示'
}

async function refresh() {
  failed.value = false
  try {
    await listClinics()
  } catch {
    failed.value = true
  }
}

function pickClinic(event: Event) {
  chooseArea(area.value, Number((event.target as HTMLSelectElement).value) || undefined)
}

function pickArea(event: Event) {
  chooseArea((event.target as HTMLSelectElement).value)
}

onMounted(() => {
  locate()
  void refresh()
})
</script>

<template>
  <section class="locations" aria-label="就诊地点">
    <div class="pc-muted" aria-live="polite">{{ help[mode] }} · 院区为虚构示例</div>
    <div class="controls">
      <select aria-label="优先区域" :value="area" @change="pickArea">
        <option value="">全部区域</option>
        <option v-for="name in areas" :key="name" :value="name">优先{{ name }}</option>
      </select>
      <select aria-label="到诊院区" :value="clinicId ?? ''" @change="pickClinic">
        <option value="">全部院区</option>
        <option v-for="c in options" :key="c.id" :value="c.id">{{ c.name }}</option>
      </select>
      <button type="button" class="el-link" @click="locate(true)">重新定位</button>
      <button v-if="demo && open[0]" type="button" class="el-link" @click="useExample(open[0])">模拟位置</button>
      <button v-if="failed" type="button" class="el-link" @click="refresh">重试加载院区</button>
    </div>
  </section>
</template>

<style scoped>
.locations { margin-block: 12px; line-height: 1.6; }
.controls { display: flex; align-items: center; gap: 4px 12px; flex-wrap: wrap; margin-top: 4px; }
.controls select { padding: 0 8px; border: 1px solid var(--color-hairline-soft); border-radius: var(--radius-md); color: var(--color-ink); background: var(--color-canvas); max-width: 100%; }
.controls button { border: 0; background: none; font: inherit; color: var(--color-action); cursor: pointer; }
.controls > * { min-height: 44px; }
</style>
