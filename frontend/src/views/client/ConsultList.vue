<script setup lang="ts">
import EmptyState from '@/components/EmptyState.vue'
import { loadWithSavedScroll } from '@/utils/listScroll'
import LoadFailure from '@/components/LoadFailure.vue'
import { computed, onMounted, ref } from 'vue'
import { ArrowRight } from '@element-plus/icons-vue'
import type { ConsultSessionVo, Schema } from '@/api/types'
import { consultSessions } from '@/api/user'
import { SESSION_STATUS, tagType, text } from '@/utils/dict'
import { since } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import StatusChip from '@/components/StatusChip.vue'

const rows = ref<ConsultSessionVo[]>([])
const loader = createViewLoader(true)
const phase = computed(() =>
  resolveViewPhase({
    loading: loader.loading.value,
    loadedOnce: loader.loadedOnce.value,
    failed: loader.failed.value,
    hasData: rows.value.length > 0
  })
)
const pageNum = ref(1)
const total = ref(0)
const status = ref<Schema<'ConsultSessionStatus'> | null>(null)

async function load(): Promise<void> {
  const page = await loader.run(() =>
    consultSessions({ pageNum: pageNum.value, pageSize: 20, status: status.value ?? undefined })
  )
  if (!page) return
  rows.value = page.records
  total.value = page.total
}

onMounted(() => {
  void loadWithSavedScroll(load)
})
</script>

<template>
  <div class="pc-narrow">
    <LoadFailure v-if="phase === 'failed'" @retry="load" />
    <div class="list-heading">
      <h1 class="pc-title">在线问诊</h1>
      <router-link to="/doctors?serviceMode=ONLINE" custom v-slot="{ href, navigate }">
        <el-button tag="a" :href="href" type="primary" @click="navigate">发起问诊</el-button>
      </router-link>
    </div>

    <el-select v-model="status" class="status-filter" placeholder="全部状态" clearable @change="pageNum = 1; load()">
      <el-option label="待接诊" :value="0" /><el-option label="进行中" :value="1" /><el-option label="已结束" :value="2" />
    </el-select>

    <div class="list" :class="{ 'pc-refreshing': phase === 'refreshing' }" :aria-busy="loader.loading.value">
      <template v-if="phase === 'initial'">
        <div v-for="i in 4" :key="`cs-${i}`" class="pc-card sk-card sk-session" aria-hidden="true">
          <div class="sk-row">
            <el-skeleton-item variant="circle" class="sk sk-circle sk-session-ava" />
            <div class="sk-stack sk-grow">
              <el-skeleton-item class="sk sk-line sk-w-45" />
              <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-65" />
              <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-85" />
            </div>
          </div>
        </div>
      </template>
      <template v-else-if="phase !== 'failed'">
        <router-link v-for="s in rows" :key="s.id" class="pc-card row" :to="`/consult/${s.id}`">
          <el-badge :value="s.myUnread" :hidden="!s.myUnread" :max="99">
            <el-avatar :size="42" :src="$imageUrl(s.doctorAvatar)" class="ava" alt="">{{ s.doctorName?.[0] }}</el-avatar>
          </el-badge>
          <div class="mid">
            <div class="l1">
              <b>{{ s.doctorName }}</b>
              <StatusChip :tone="tagType(SESSION_STATUS, s.status)">{{ text(SESSION_STATUS, s.status) }}</StatusChip>
            </div>
            <div class="pc-muted l2">
              <span>{{ s.petName }}</span><span class="when">{{ since(s.lastMessageTime || s.createTime) }}</span>
            </div>
            <p class="last">{{ s.lastMessage || '还没有消息，先描述一下宠物的情况' }}</p>
          </div>
          <el-icon class="arrow"><ArrowRight /></el-icon>
        </router-link>

        <EmptyState v-if="phase === 'empty'" description="暂无问诊会话">
          <template #description>
            <p class="pc-muted">选择医生，发起免费图文问诊</p>
          </template>
          <router-link to="/doctors?serviceMode=ONLINE" custom v-slot="{ href, navigate }">
            <el-button tag="a" :href="href" @click="navigate">去找医生</el-button>
          </router-link>
        </EmptyState>
      </template>
    </div>
    <el-pagination v-if="total > 20" v-model:current-page="pageNum" :page-size="20" :total="total"
                   layout="prev, pager, next" @current-change="load" />
  </div>
</template>

<style scoped>
.list-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
.list-heading h1.pc-title { margin: 8px 0; }
.list-heading .el-button { flex-shrink: 0; }
.status-filter { width: 100%; margin-bottom: 12px; }
.list { display: grid; gap: 12px; min-height: 200px; grid-template-columns: minmax(0, 1fr); align-content: start; }
.row { display: flex; align-items: center; gap: 12px; cursor: pointer; padding: 16px; }
@media (hover: hover) and (pointer: fine) {
  .row:hover { border-color: var(--color-border-strong); }
}
.ava { background: var(--color-ink); color: var(--color-on-primary); flex-shrink: 0; }
.mid { flex: 1; min-width: 0; }
.l1 { display: flex; align-items: center; gap: 8px; }
.l1 b { font-size: var(--font-reading); font-weight: 600; color: var(--color-ink); }
.when { margin-left: auto; font-size: 13px; flex-shrink: 0; }
.l2 { margin-top: 4px; font-size: var(--font-label); display: flex; align-items: center; gap: 8px; }
.last {
  margin: 6px 0 0; font-size: var(--font-label); color: var(--color-muted);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.arrow { color: var(--color-muted-soft); flex-shrink: 0; }
.l1 { flex-wrap: wrap; gap: 6px 8px; }
.l1 b { overflow-wrap: anywhere; }
.l2 { justify-content: space-between; flex-wrap: wrap; gap: 4px 8px; }
.when { white-space: nowrap; }
.row > .el-badge { flex-shrink: 0; }
.sk-session { padding: 16px; }
.sk-session-ava { width: 42px; height: 42px; }
.sk-grow { flex: 1; min-width: 0; gap: 8px; }
</style>
