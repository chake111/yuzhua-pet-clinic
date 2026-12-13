<script setup lang="ts">
import { ref, watch } from 'vue'
import { appointmentPage } from '@/api/user'
import type { AppointmentVo } from '@/api/types'
import { useUserStore } from '@/stores/client'

const user = useUserStore()
const changes = ref<AppointmentVo[]>([])

watch(() => user.userId, (id, _, cleanup) => {
  changes.value = []
  if (!id) return
  let active = true
  let loading = false
  async function refresh() {
    if (loading || document.hidden) return
    loading = true
    try {
      const page = await appointmentPage({ status: 3, clinicChanges: true, pageSize: 20, pageNum: 1 })
      if (active) {
        changes.value = page.records ?? []
      }
    } catch {
      // 原因: 保留上次同步的停诊通知，切回页面或下一次轮询时重试
    } finally {
      loading = false
    }
  }
  const refreshOnReturn = () => { void refresh() }
  refreshOnReturn()
  const timer = window.setInterval(refreshOnReturn, 60000)
  document.addEventListener('visibilitychange', refreshOnReturn)
  cleanup(() => {
    active = false
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', refreshOnReturn)
  })
}, { immediate: true })

function status(row: AppointmentVo) {
  if (row.refundStatus === 'REFUNDED') return '已原路退款'
  if (row.refundStatus === 'PENDING') return '原路退款中'
  if (row.refundStatus === 'FAILED' || row.refundStatus === 'MANUAL') return '退款待核实'
  return '原预约已取消'
}
</script>

<template>
  <section v-if="changes.length" class="pc-card" aria-label="停诊通知" aria-live="polite">
    <strong>停诊通知</strong>
    <p v-for="row in changes" :key="row.id">
      {{ row.appointmentDate }} {{ row.doctorName }} {{ row.cancelBy === 'CLINIC' ? '停诊' : '院方取消预约' }}，{{ status(row) }}。
      <router-link :to="'/order/' + row.id">查看原因和改约方式</router-link>
    </p>
  </section>
</template>
