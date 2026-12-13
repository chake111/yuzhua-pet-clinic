<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref } from 'vue'
import type { ButtonInstance, PopoverInstance } from 'element-plus'
import { ArrowDown, Location } from '@element-plus/icons-vue'
import { area, clinicId, clinics, listClinics, locate, mode } from '@/composables/nearby'

// 原因: 展开面板时才下载区域、院区选择器。
const ClinicControls = defineAsyncComponent(() => import('./ClinicControls.vue'))

const panel = ref<PopoverInstance>()
const trigger = ref<ButtonInstance>()
const expanded = ref(false)
const failed = ref(false)
const available = computed(() => clinics.value.filter(c => c.status === 1))
const selection = computed(() =>
  available.value.find(c => c.id === clinicId.value)?.name || area.value || '全部院区'
)

async function refresh() {
  failed.value = false
  try {
    await listClinics()
  } catch {
    failed.value = true
  }
}

function onEscape(event: KeyboardEvent) {
  if (event.target instanceof Element && event.target.matches('[role="combobox"][aria-expanded="true"]')) return
  if (expanded.value) close()
}

function close() {
  panel.value?.hide()
  trigger.value?.ref?.focus({ preventScroll: true })
}

onMounted(() => {
  locate()
  void refresh()
})
</script>

<template>
  <section class="locations" aria-label="就诊地点" @keydown.esc.capture="onEscape">
    <el-popover ref="panel" trigger="click" placement="bottom-end" :show-arrow="false" :teleported="false" :persistent="false"
                width="min(300px, 100vw - 2 * var(--page-margin))" popper-class="clinic-popover"
                :hide-after="0" role="dialog" aria-label="选择院区" @before-enter="expanded = true" @before-leave="expanded = false">
      <template #reference>
        <el-button ref="trigger" class="trigger" :title="selection" :aria-expanded="expanded" aria-haspopup="dialog">
          <el-icon class="pin" :size="17"><Location /></el-icon>
          <span class="selection">{{ selection }}</span>
          <el-icon :size="12"><ArrowDown /></el-icon>
        </el-button>
      </template>
      <ClinicControls :clinics="available" :failed="failed" @retry="refresh" @done="close" />
    </el-popover>
    <span class="sr-only" role="status">{{ mode === 'pending' ? '正在定位' : '' }}</span>
  </section>
</template>

<style scoped>
.locations { min-width: 0; line-height: 1.6; }
.locations .trigger {
  max-width: 100%; padding: 0; border: 0; border-radius: var(--radius-sm);
  background: none; color: var(--color-body); font: inherit;
}
.trigger :deep(> span) { min-width: 0; gap: 5px; }
.trigger .selection { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin: 0; }
.locations :deep(.clinic-popover) {
  padding: 16px; color: var(--color-body); border: 1px solid var(--color-hairline);
  border-radius: var(--radius-lg); box-shadow: var(--shadow-card);
}
@media (max-width: 359px) { .trigger .pin { display: none; } }
</style>
