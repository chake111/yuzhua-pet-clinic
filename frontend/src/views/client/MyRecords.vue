<script setup lang="ts">
import EmptyState from '@/components/EmptyState.vue'
import { loadWithSavedScroll } from '@/utils/listScroll'
import LoadFailure from '@/components/LoadFailure.vue'
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { MedicalRecordVo } from '@/api/types'
import { recordPage } from '@/api/user'
import { toDate } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'

const router = useRouter()
const route = useRoute()
const rows = ref<MedicalRecordVo[]>([])
const total = ref(0)
const petId = ref(Number(route.query.petId) || undefined)
const pageNum = ref(Math.max(1, (typeof route.query.page === 'string' ? parseInt(route.query.page, 10) : 1) || 1))
const pageSize = 10
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({
  loading: loader.loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: rows.value.length > 0
}))

async function load(): Promise<void> {
  const page = await loader.run(async () => {
    await router.replace({ query: { petId: petId.value, page: pageNum.value > 1 ? pageNum.value : undefined } })
    return recordPage({ petId: petId.value, pageNum: pageNum.value, pageSize })
  })
  if (page === undefined) return
  rows.value = page.records
  total.value = page.total
}

function changePage() {
  window.scrollTo({ top: 0 })
  void load()
}
onMounted(() => {
  void loadWithSavedScroll(load)
})
</script>

<template>
  <div class="wrap">
    <h1 class="pc-title">病历处方</h1>
    <el-tag v-if="petId" closable @close="petId = undefined; pageNum = 1; load()">已按宠物筛选</el-tag>
    <div class="list" :class="{ 'pc-refreshing': phase === 'refreshing' }" :aria-busy="loader.loading.value">
      <LoadFailure v-if="loader.refreshFailed.value" message="刷新失败，正在显示上次的结果" @retry="load" />
    <LoadFailure v-if="phase === 'failed'" @retry="load" />
      <template v-else-if="phase === 'initial'">
        <div v-for="i in 3" :key="i" class="pc-card sk-card sk-rec" aria-hidden="true">
          <div class="sk-row sk-between">
            <el-skeleton-item class="sk sk-line sk-w-45" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-25" />
          </div>
          <el-skeleton-item class="sk sk-line sk-w-85" />
          <el-skeleton-item class="sk sk-line sk-w-65" />
          <div class="sk-row sk-between sk-rec-bt">
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-35" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-25" />
          </div>
        </div>
      </template>
      <template v-else>
        <div class="pc-card row" v-for="r in rows" :key="r.id" @click="router.push('/record/' + r.id)">
          <div class="top">
            <router-link :to="`/record/${r.id}`" class="rec-title"><b>{{ r.petName || '已删除的宠物' }}</b></router-link>
            <span class="pc-muted">{{ r.doctorName }} {{ r.departmentName }}</span>
            <span class="pc-muted when">{{ toDate(r.visitDate) }}</span>
          </div>
          <p class="dg"><i>诊断</i>{{ r.diagnosis || '—' }}</p>
          <p v-if="r.prescription" class="rx"><i>处方</i>{{ r.prescription }}</p>
          <div class="bt">
            <span class="pc-muted no">{{ r.recordNo }}</span>
            <router-link :to="`/record/${r.id}`" custom v-slot="{ href, navigate }">
              <el-button tag="a" :href="href" link @click="navigate">查看病历 →</el-button>
            </router-link>
          </div>
        </div>

        <EmptyState v-if="phase === 'empty'" description="还没有病历记录">
          <router-link to="/doctors" custom v-slot="{ href, navigate }">
            <el-button tag="a" :href="href" type="primary" @click="navigate">去预约</el-button>
          </router-link>
        </EmptyState>
      </template>
    </div>

    <el-pagination v-if="total > pageSize" v-model:current-page="pageNum" :page-size="pageSize" :total="total"
                   layout="prev, pager, next" background small class="pager" @current-change="changePage" />
  </div>
</template>

<style scoped>
.wrap { display: flex; flex-direction: column; gap: 12px; min-height: 180px; }
.list { display: flex; flex-direction: column; gap: 12px; min-height: 180px; }
.sk-rec { min-height: 148px; }
.sk-between { justify-content: space-between; }
.sk-rec-bt { margin-top: 4px; padding-top: 10px; border-top: 1px solid var(--color-hairline-soft); }
.rec-title:hover { text-decoration: underline; text-underline-offset: 4px; }
.top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.top b { font-size: var(--font-reading); font-weight: 600; color: var(--color-ink); }
.when { margin-left: auto; }
.dg, .rx { margin: 8px 0 0; font-size: var(--font-reading); line-height: var(--line-reading); }
.rx { color: var(--color-body); }
.dg i, .rx i { font-style: normal; color: var(--color-muted); margin-right: 4px; }
.bt { display: flex; align-items: center; justify-content: space-between; margin-top: 12px; padding-top: 8px; border-top: 1px dashed var(--color-hairline); }
.no { font-size: 13px; font-family: ui-monospace, Menlo, Consolas, monospace; }
.pager { align-self: center; }
.wrap > h1 { margin-bottom: 0; }
.top b, .dg, .rx, .no { overflow-wrap: anywhere; }
.bt { gap: 12px; flex-wrap: wrap; border-top-style: solid; border-color: var(--color-hairline-soft); }
.bt .el-button { margin-left: auto; }
</style>
