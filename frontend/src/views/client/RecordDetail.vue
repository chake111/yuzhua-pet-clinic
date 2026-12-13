<script setup lang="ts">
import { useSafeBack } from '@/composables/useSafeBack'
const back = useSafeBack('/me/records')
import { ElMessage } from 'element-plus'
import EmptyState from '@/components/EmptyState.vue'
import LoadFailure from '@/components/LoadFailure.vue'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import type { MedicalRecordVo } from '@/api/types'
import { recordDetail } from '@/api/user'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import MedicalRecordSheet from '@/components/MedicalRecordSheet.vue'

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
}
onMounted(() => {
  void load()
})
async function copyAdvice() {
  if (!row.value?.advice) return
  try {
    await navigator.clipboard.writeText(row.value.advice)
    ElMessage.success('已复制医嘱')
  } catch { ElMessage.warning('请长按医嘱复制') }
}
function printRecord() { window.print() }
</script>

<template>
  <div class="pc-narrow">
    <el-page-header class="back" title="返回" :content="row ? undefined : '电子病历'" @back="back()" />
    <h1 v-if="!row" class="sr-only">电子病历</h1>
    <div class="content" :aria-busy="loader.loading.value">
      <LoadFailure v-if="phase === 'failed'" @retry="load" />
      <div v-else-if="phase === 'initial'" class="pc-card sk-card sk-sheet" aria-hidden="true">
        <div class="sk-row sk-sheet-head">
          <el-skeleton-item variant="h3" class="sk sk-line-lg sk-w-35" />
          <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-25" />
        </div>
        <div class="sk-row">
          <el-skeleton-item class="sk sk-sheet-ava" />
          <div class="sk-stack sk-grow">
            <el-skeleton-item class="sk sk-line sk-w-35" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-50" />
          </div>
        </div>
        <div class="sk-meta-grid">
          <el-skeleton-item class="sk sk-line" />
          <el-skeleton-item class="sk sk-line" />
          <el-skeleton-item class="sk sk-line" />
        </div>
        <div v-for="i in 3" :key="i" class="sk-stack sk-section">
          <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-25" />
          <el-skeleton-item class="sk sk-line sk-w-85" />
          <el-skeleton-item class="sk sk-line sk-w-65" />
        </div>
      </div>
      <template v-else-if="row">
        <MedicalRecordSheet :record="row">
          <template #followup-action>
            <router-link to="/doctors" custom v-slot="{ href, navigate }">
              <el-button tag="a" :href="href" @click="navigate">去预约</el-button>
            </router-link>
          </template>
        </MedicalRecordSheet>
        <div class="ops">
          <el-button v-if="row.advice" @click="copyAdvice">复制医嘱</el-button>
          <el-button @click="printRecord">打印病历</el-button>
          <router-link v-if="row.doctorId" :to="{ path: '/book/' + row.doctorId, query: { petId: row.petId } }">预约复诊</router-link>
          <router-link to="/me/records" custom v-slot="{ href, navigate }">
            <el-button tag="a" :href="href" @click="navigate">全部病历</el-button>
          </router-link>
          <router-link :to="`/order/${row.appointmentId}`" custom v-slot="{ href, navigate }">
            <el-button tag="a" :href="href" type="primary" @click="navigate">查看这次预约</el-button>
          </router-link>
        </div>
      </template>
      <EmptyState v-else description="暂无病历内容" />
    </div>
  </div>
</template>

<style scoped>
.back { margin-bottom: 20px; }
.content { min-height: 440px; }
.sk-sheet { padding: 24px; gap: 18px; min-height: 440px; }
.sk-sheet-head { justify-content: space-between; padding-bottom: 16px; border-bottom: 2px solid var(--color-hairline); }
.sk-sheet-ava { width: 40px; height: 40px; border-radius: var(--radius-sm); flex-shrink: 0; }
.sk-grow { flex: 1; gap: 8px; }
.sk-meta-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
.sk-section { padding-top: 16px; border-top: 1px solid var(--color-hairline-soft); gap: 8px; }
.ops { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 20px; }
.ops .el-button { flex: 1; margin: 0; min-width: 120px; }
@media print { .ops, .back { display: none; } }
</style>
