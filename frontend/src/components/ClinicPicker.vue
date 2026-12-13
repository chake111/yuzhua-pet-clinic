<script setup lang="ts">
import { computed, onMounted, ref, useId } from 'vue'
import { area, chooseArea, clinicId, clinics, listClinics, locate, mode } from '@/composables/nearby'

defineProps<{ compact?: boolean }>()

const panelId = useId()
const failed = ref(false)
const open = computed(() => clinics.value.filter(c => c.status === 1))
const areas = computed(() => [...new Set(open.value.map(c => c.area))])
const options = computed(() => open.value.filter(c => !area.value || c.area === area.value))

const selection = computed(() =>
  open.value.find(c => c.id === clinicId.value)?.name || area.value || '全部院区'
)

const help = {
  initial: '可按区域或院区查找医生',
  pending: '正在定位，仍可手动选择',
  denied: '定位权限已关闭，可手选或在浏览器网站设置中允许位置访问后重新定位',
  unavailable: '暂时无法定位，可手选或重试',
  current: '按当前位置推荐，直线距离仅供参考',
  manual: '按您的选择查找，重新定位可恢复附近推荐'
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
  <section class="locations" :class="{ compact }" aria-label="就诊地点">
    <template v-if="compact">
      <button type="button" class="trigger" :popovertarget="panelId" :title="selection">
        <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" aria-hidden="true">
          <path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 1 1 16 0Z" />
          <circle cx="12" cy="10" r="2.7" />
        </svg>
        <span>{{ selection }}</span>
      </button>
      <span class="sr-only" role="status">{{ mode === 'pending' ? '正在定位' : '' }}</span>
    </template>
    <div v-else class="pc-muted" aria-live="polite">{{ help[mode] }}。所列院址不接待线下就诊。</div>
    <div class="controls" :id="compact ? panelId : undefined" :popover="compact ? 'auto' : undefined">
      <label v-if="compact" :for="panelId + '-area'">优先区域</label>
      <select :id="panelId + '-area'" aria-label="优先区域" :value="area" @change="pickArea">
        <option value="">全部区域</option>
        <option v-for="name in areas" :key="name" :value="name">优先{{ name }}</option>
      </select>
      <label v-if="compact" :for="panelId + '-clinic'">到诊院区</label>
      <select :id="panelId + '-clinic'" aria-label="到诊院区" :value="clinicId ?? ''" @change="pickClinic">
        <option value="">全部院区</option>
        <option v-for="c in options" :key="c.id" :value="c.id">{{ c.name }}</option>
      </select>
      <div v-if="compact && (mode === 'denied' || mode === 'unavailable')" class="pc-muted" role="status">
        {{ mode === 'denied' ? '定位权限已关闭' : '暂时无法定位' }}
      </div>
      <button type="button" class="el-link" :disabled="compact && mode === 'pending'" @click="locate(true)">
        {{ compact && mode === 'pending' ? '定位中…' : '重新定位' }}
      </button>
      <button v-if="compact" type="button" class="done" :popovertarget="panelId" popovertargetaction="hide">完成</button>
      <button v-if="failed" type="button" class="el-link retry" @click="refresh">重试加载院区</button>
    </div>
  </section>
</template>

<style scoped>
.locations { margin-block: 12px; line-height: 1.6; }
.controls:not([popover]) { display: flex; align-items: center; gap: 4px 12px; flex-wrap: wrap; margin-top: 4px; }
.controls select { padding: 0 8px; border: 1px solid var(--color-hairline-soft); border-radius: var(--radius-md); color: var(--color-ink); background: var(--color-canvas); max-width: 100%; }
.controls button { border: 0; background: none; font: inherit; color: var(--color-action); cursor: pointer; }
.controls :is(select, button) { min-height: 44px; }

.compact { min-width: 0; margin: 0; }
.trigger {
  display: flex; align-items: center; gap: 5px; max-width: 100%; min-height: 44px;
  padding: 0; border: 0; border-radius: var(--radius-sm); background: none; color: var(--color-body); font: inherit; cursor: pointer;
}
.trigger svg { flex: none; }
.trigger span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.trigger::after {
  content: ''; flex: none; width: 6px; height: 6px; margin: 0 3px 4px;
  border: solid currentColor; border-width: 0 1px 1px 0; transform: rotate(45deg);
}
.controls:popover-open {
  display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 12px; align-items: center;
  width: min(300px, 100vw - 2 * var(--page-margin)); padding: 16px;
  background: var(--color-canvas); color: var(--color-body); border: 1px solid var(--color-hairline);
  border-radius: var(--radius-lg); box-shadow: var(--shadow-card);
}
.controls .done { justify-self: end; padding-inline: 20px; color: var(--color-canvas); background: var(--color-ink); border-radius: var(--radius-md); }
.controls :is(.pc-muted, .retry) { grid-column: 1 / -1; }
@supports (position-area: bottom span-left) {
  .controls:popover-open { inset: auto; position-area: bottom span-left; justify-self: end; margin: 0; position-try-fallbacks: flip-block; }
}
@media (max-width: 359px) { .trigger svg { display: none; } }
</style>
