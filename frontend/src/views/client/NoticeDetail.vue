<script setup lang="ts">
import { useSafeBack } from '@/composables/useSafeBack'
const back = useSafeBack('/notices')
import EmptyState from '@/components/EmptyState.vue'
import LoadFailure from '@/components/LoadFailure.vue'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { View } from '@element-plus/icons-vue'
import type { NoticeVo } from '@/api/types'
import { noticeDetail } from '@/api/user'
import { NOTICE_TYPE, text } from '@/utils/dict'
import { toDateTime } from '@/utils/format'
import { openImageViewer } from '@/utils/imageViewer'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import StatusChip from '@/components/StatusChip.vue'

const route = useRoute()
const row = ref<NoticeVo | null>(null)
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({
  loading: loader.loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: row.value !== null
}))
const bodySkeletons = ['sk-w-85', 'sk-w-75', 'sk-w-85', 'sk-w-65'] as const

async function load(): Promise<void> {
  const data = await loader.run(() => noticeDetail(Number(route.params.id)))
  if (data === undefined) return
  row.value = data
}
onMounted(() => {
  void load()
})
</script>

<template>
  <div class="pc-narrow">
    <el-page-header class="back" content="公告详情" @back="back()" />
    <h1 v-if="!row" class="sr-only">医院公告</h1>
    <div class="content" :aria-busy="loader.loading.value">
      <LoadFailure v-if="phase === 'failed'" @retry="load" />
      <div v-else-if="phase === 'initial'" class="pc-card art sk-card sk-art" aria-hidden="true">
        <el-skeleton-item variant="h3" class="sk sk-line-lg sk-w-85" />
        <el-skeleton-item variant="h3" class="sk sk-line-lg sk-w-50" />
        <div class="sk-row">
          <el-skeleton-item class="sk sk-pill sk-meta-chip" />
          <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-35" />
        </div>
        <el-skeleton-item class="sk sk-cover" />
        <div class="sk-stack sk-body">
          <el-skeleton-item v-for="(w, idx) in bodySkeletons" :key="idx" class="sk sk-line" :class="w" />
        </div>
      </div>
      <template v-else-if="row">
        <article class="pc-card art">
          <h1>{{ row.title }}</h1>
          <div class="meta">
            <StatusChip tone="plain">{{ text(NOTICE_TYPE, row.type) }}</StatusChip>
            <span>{{ toDateTime(row.publishTime || row.createTime) }}</span>
            <span class="vc"><el-icon><View /></el-icon>{{ row.viewCount || 0 }} 次阅读</span>
          </div>
          <el-button v-if="row.cover" class="cover-btn pc-control" :aria-label="`放大查看封面：${row.title}`"
                  @click="openImageViewer(row.cover, 0, { title: row.title })">
            <el-image :src="$imageUrl(row.cover)" fit="cover" class="cover" alt="" />
          </el-button>
          <p v-if="row.summary" class="sum">{{ row.summary }}</p>
          <div class="body">{{ row.content }}</div>
          <p class="pc-muted foot">内容仅作养宠参考，不能替代面诊。宠物出现急重症状请立即到院。</p>
        </article>
        <div class="ops">
          <router-link to="/notices" custom v-slot="{ href, navigate }">
            <el-button tag="a" :href="href" @click="navigate">返回列表</el-button>
          </router-link>
          <router-link to="/doctors" custom v-slot="{ href, navigate }">
            <el-button tag="a" :href="href" type="primary" @click="navigate">预约医生</el-button>
          </router-link>
        </div>
      </template>
      <EmptyState v-else description="暂无公告内容" />
    </div>
  </div>
</template>

<style scoped>
.back { margin-bottom: 12px; }
.content { min-height: 360px; }
.art { padding: 20px 16px; }
.sk-art { min-height: 400px; }
.sk-meta-chip { width: 64px; }
.sk-cover { width: 100%; height: 156px; border-radius: var(--radius-sm); margin-top: 4px; }
.sk-body { margin-top: 4px; }
h1 { margin: 0 0 12px; font-size: 22px; font-weight: 700; line-height: 1.45; color: var(--color-ink); }
.meta { display: flex; align-items: center; gap: 12px; font-size: 13px; color: var(--color-muted); flex-wrap: wrap; }
.vc { display: flex; align-items: center; gap: 3px; }
.cover-btn { display: block; width: 100%; padding: 0; border: 0; background: none; margin-top: 16px; border-radius: var(--radius-sm); cursor: zoom-in; }
.cover { display: block; width: 100%; aspect-ratio: 16 / 9; border-radius: var(--radius-sm); }
/* 摘要用"灰底 + 墨黑竖条"代替品牌色竖条：装饰不该借动作色 */
.sum {
  margin: 16px 0 0; padding: 8px 12px; background: var(--color-surface-soft); color: var(--color-ink);
  border-left: 3px solid var(--color-ink); border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  font-size: 13px; line-height: 1.6;
}
.body { margin-top: 16px; font-size: var(--font-reading); line-height: var(--line-reading); white-space: pre-wrap; word-break: break-word; }
.foot { margin: 24px 0 0; padding-top: 12px; border-top: 1px dashed var(--color-hairline); font-size: var(--font-label); line-height: 1.6; }
.ops { display: flex; gap: 12px; margin-top: 16px; }
.ops .el-button { flex: 1; }
.art h1, .body { overflow-wrap: anywhere; }
.sum { border-left: 0; border-radius: var(--radius-sm); font-size: 14px; }
.ops { flex-wrap: wrap; }
.ops .el-button { margin: 0; min-width: 120px; }
</style>
