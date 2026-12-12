<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { referralSummary } from '@/composables/referrals'
import type { Schema } from '@/api/types'
import { toDateTime } from '@/utils/format'

const props = defineProps<{ appointmentId: number }>()
const item = ref<Schema<'ReferralSummaryVo'> | null>(null)
let epoch = 0
let timer: ReturnType<typeof setTimeout>

async function refresh() {
  const version = ++epoch
  clearTimeout(timer)
  if (document.hidden) {
    item.value = null
    return
  }
  const dto = await referralSummary(props.appointmentId).catch(() => null)
  if (version !== epoch) return
  item.value = dto ?? null
  if (dto) timer = setTimeout(refresh, 15000)
}

const recheck = () => { void refresh() }
watch(() => props.appointmentId, () => {
  item.value = null
  void refresh()
})
onMounted(() => {
  void refresh()
  document.addEventListener('visibilitychange', recheck)
})
onBeforeUnmount(() => {
  epoch++
  clearTimeout(timer)
  document.removeEventListener('visibilitychange', recheck)
})
</script>

<template>
  <section v-if="item" class="pc-card">
    <h3>问诊转诊 · {{ item.serviceName }}</h3>
    <p>{{ item.summary }}</p>
    <p class="pc-muted">宠主授权至 {{ toDateTime(item.expiresAt) }}，本次接诊结束后停止共享。</p>
  </section>
</template>
