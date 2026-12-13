<script setup lang="ts">
import { useSafeBack } from '@/composables/useSafeBack'
const back = useSafeBack('/admin/records')
import { useAdminStore } from '@/stores/admin'
import { nextTick } from 'vue'
const store = useAdminStore()
import EmptyState from '@/components/EmptyState.vue'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import type { MedicalRecordVo } from '@/api/types'
import { recordDetail } from '@/api/admin'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import MedicalRecordSheet from '@/components/MedicalRecordSheet.vue'
import LoadFailure from '@/components/LoadFailure.vue'

const route = useRoute()
const row = ref<MedicalRecordVo | null>(null)
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({
  loading: loader.loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: row.value !== null
}))

async function load(): Promise<void> {
  const data = await loader.run(() => recordDetail(Number(route.params.id)))
  if (data === undefined) return
  row.value = data
  if (data && route.query.print === '1') {
    await nextTick()
    window.print()
  }
}

const print = (): void => window.print()

onMounted(() => { void load() })
</script>

<template>
  <div class="page">
    <div class="bar">
      <el-page-header title="返回" :content="row ? undefined : '电子病历'" @back="back()" />
      <h1 v-if="!row" class="sr-only">电子病历</h1>
      <div class="actions" v-if="row && phase !== 'failed'">
        <router-link :to="`/admin/appointment/${row.appointmentId}`" custom v-slot="{ href, navigate }">
          <el-button tag="a" :href="href" @click="navigate">关联预约单</el-button>
        </router-link>
        <router-link v-if="store.isDoctor" :to="'/admin/workbench/' + row.appointmentId">前往工作台修订</router-link>
        <el-button type="primary" @click="print">打印病历</el-button>
      </div>
    </div>
    <div class="content" :aria-busy="loader.loading.value">
      <LoadFailure v-if="phase === 'failed'" @retry="load" />
      <div v-else-if="phase === 'initial'" class="pc-card sheet sk-card sk-rec-sheet" aria-hidden="true">
        <div class="sk-row sk-top">
          <el-skeleton-item variant="h3" class="sk sk-line-lg sk-w-35" />
          <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-25" />
        </div>
        <div class="sk-row">
          <el-skeleton-item class="sk sk-ava" />
          <div class="sk-stack sk-grow">
            <el-skeleton-item class="sk sk-line sk-w-35" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-50" />
          </div>
        </div>
        <div v-for="i in 4" :key="i" class="sk-stack sk-blk">
          <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-25" />
          <el-skeleton-item class="sk sk-line sk-w-85" />
        </div>
      </div>
      <MedicalRecordSheet v-else-if="row" class="sheet" :record="row" />
      <EmptyState v-else description="暂无病历内容" />
    </div>
  </div>
</template>

<style scoped>
.page { gap: 20px; }
.bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; width: 100%; max-width: 820px; margin: 0 auto; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.actions .el-button { margin: 0; }
.content { width: 100%; min-height: 440px; }
.sheet { width: 100%; max-width: 820px; margin: 0 auto; }
.sk-rec-sheet { padding: 24px; gap: 18px; min-height: 440px; }
.sk-top { justify-content: space-between; padding-bottom: 16px; border-bottom: 2px solid var(--color-hairline); }
.sk-ava { width: 40px; height: 40px; border-radius: var(--radius-sm); flex-shrink: 0; }
.sk-grow { flex: 1; gap: 8px; }
.sk-blk { padding-top: 14px; border-top: 1px solid var(--color-hairline-soft); gap: 8px; }
@media screen {
  .sheet { padding: 24px; }
  .sheet :deep(.patient) { margin-top: 16px; }
  .sheet :deep(.record-meta) { margin-top: 16px; padding-bottom: 16px; }
  .sheet :deep(.record-section) { padding: 14px 0; }
  .sheet :deep(.record-section.diagnosis) { padding: 16px; }
  .sheet :deep(.record-followup) { padding: 14px 0; }
}
@media print {
  .bar { display: none; }
  .sheet { max-width: none; }
}
</style>
