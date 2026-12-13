<script setup lang="ts">
import { useUserStore } from '@/stores/client'
import EmptyState from '@/components/EmptyState.vue'
import LoadFailure from '@/components/LoadFailure.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { ArrowLeft } from '@element-plus/icons-vue'
import { ElMessageBox } from '@/utils/messageBox'
import type { ConsultSessionVo } from '@/api/types'
import { closeConsult, consultDetail, consultMessages } from '@/api/user'
import { SESSION_STATUS, tagType, text } from '@/utils/dict'
import { resolvePreviewOwner } from '@/domain/consultPanelState'
import ChatSkeleton from '@/components/ChatSkeleton.vue'
import ConsultPanel from '@/components/ConsultPanel.vue'
import ImageGallery from '@/components/ImageGallery.vue'
import StatusChip from '@/components/StatusChip.vue'

const store = useUserStore()
const route = useRoute()
const id = Number(route.params.id)
const previewOwner = resolvePreviewOwner('client', id)
const session = ref<ConsultSessionVo | null>(null)
const failed = ref(false)
const loading = ref(true)
const detailsOpen = ref(false)
const presence = ref('')
const viewportHeight = ref<number | null>(null)
let revision = 0

const closed = computed(() => session.value?.status === 2 || Boolean(session.value?.moderateStatus))

async function revalidate() {
  const version = ++revision
  try {
    const data = await consultDetail(id)
    if (version !== revision) return
    session.value = data
    failed.value = false
  } catch (error) {
    if (version !== revision) return
    if ([401, 403, 404].includes((error as {code: number}).code)) {
      session.value = null
      detailsOpen.value = false
    }
    failed.value = true
    throw error
  }
}

async function load(): Promise<void> {
  loading.value = true
  try {
    await revalidate()
  } catch {
    // 原因: revalidate 已设置错误态，保留可重试入口
  } finally {
    loading.value = false
  }
}

async function closeSession(): Promise<void> {
  try {
    await ElMessageBox.confirm('关闭后将结束这次问诊。确定关闭？', '关闭问诊', {
      type: 'warning', confirmButtonText: '关闭', cancelButtonText: '再等等'
    })
  } catch {
    return
  }
  await closeConsult(id)
  ElMessage.success('已关闭')
  await load()
}

function resizeViewport(): void {
  // 原因: 软键盘会缩小 visualViewport，部分手机浏览器的 dvh 不会随之更新
  if (window.visualViewport?.scale === 1) viewportHeight.value = window.visualViewport.height
}

function onPresenceChanged(value: unknown): void {
  presence.value = typeof value === 'string' ? value : ''
}

onMounted(() => {
  void load()
  resizeViewport()
  window.visualViewport?.addEventListener('resize', resizeViewport)
  window.visualViewport?.addEventListener('scroll', resizeViewport)
})
onBeforeUnmount(() => window.visualViewport?.removeEventListener('resize', resizeViewport))

</script>

<template>
  <div class="pc-narrow page" :style="viewportHeight ? { height: `${viewportHeight}px` } : undefined">
    <header class="head">
      <router-link to="/consult" custom v-slot="{ href, navigate }">
        <el-button tag="a" :href="href" text class="back" aria-label="返回问诊列表" @click="navigate">
          <el-icon :size="22"><ArrowLeft /></el-icon>
        </el-button>
      </router-link>
      <el-avatar v-if="session" :size="36" :src="$imageUrl(session.doctorAvatar)" class="ava" alt="">{{ session.doctorName?.[0] }}</el-avatar>
      <div class="identity">
        <h1>{{ session?.doctorName || '图文问诊' }}</h1>
        <div v-if="session" class="meta">
          <span>{{ session.petName }}的问诊</span>
          <span class="presence" role="status">{{ closed ? '已结束' : session.status === 0 ? '等待医生接诊' : presence }}</span>
        </div>
      </div>
      <el-button v-if="session" class="details-button" @click="detailsOpen = true; load()">
        {{ closed ? '资料与小结' : '问诊资料' }}
      </el-button>
    </header>
    <div class="panel" :aria-busy="!session && loading">
      <LoadFailure v-if="!session && failed" @retry="load" />
      <ChatSkeleton v-else-if="!session && loading" shell kind="client" />
      <ConsultPanel v-else-if="session" :clinic-id="session.clinicId" :pet-id="session.petId" :key="id" :revalidate="revalidate" :account="store.userId" :session-id="id" kind="client" :closed="closed" :preview-owner="previewOwner"
                    :fetch-messages="consultMessages" :doctor-id="session.doctorId ?? undefined" peer-label="医生"
                    @status-changed="load" @presence-changed="onPresenceChanged" />
      <EmptyState v-else description="找不到这个问诊会话">
        <router-link to="/consult" custom v-slot="{ href, navigate }">
          <el-button tag="a" :href="href" type="primary" @click="navigate">返回列表</el-button>
        </router-link>
      </EmptyState>
    </div>
    <el-drawer v-if="session" v-model="detailsOpen" title="问诊资料" direction="btt" size="auto"
               :style="{ maxWidth: '760px', margin: '0 auto', maxHeight: '80dvh', borderRadius: '16px 16px 0 0' }">
      <div class="details">
        <StatusChip :tone="tagType(SESSION_STATUS, session.status)">{{ text(SESSION_STATUS, session.status) }}</StatusChip>
        <section><h2>就诊宠物</h2><p>{{ session.petName }}</p></section>
        <section><h2>病情描述</h2><p>{{ session.symptom || '未填写病情描述' }}</p></section>
        <section v-if="session.images">
          <h2>症状照片</h2>
          <ImageGallery :urls="session.images" :size="80" :gap="8" :preview-owner="previewOwner" label="症状照片" />
        </section>
        <section><h2>接诊医生</h2><p>{{ session.doctorName }}</p></section>
        <section v-if="session.doctorUnavailable"><p>原医生暂时无法继续接诊，可关闭本次问诊并重新选择医生。</p></section>
        <section><h2>问诊小结</h2><p>{{ session.summary || (closed ? '本次问诊未填写小结' : '医生结束问诊后可在这里查看。') }}</p></section>
        <el-button v-if="session.status === 0 || session.doctorUnavailable" class="close-session" @click="closeSession">关闭会话</el-button>
      </div>
    </el-drawer>
  </div>
</template>

<style scoped>
.page {
  display: flex; flex-direction: column;
  height: 100dvh;
  min-height: 0;
  padding: 0;
  overflow: hidden;
}
.head { display: flex; align-items: center; gap: 12px; padding: 12px 16px; flex-shrink: 0; background: var(--color-canvas); border-bottom: 1px solid var(--color-hairline-soft); }
.head .el-button { margin: 0; }
.back { flex-shrink: 0; width: 44px; padding: 0; }
.ava { background: var(--color-ink); color: var(--color-on-primary); }
.identity { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.identity h1 { margin: 0 0 4px; font-size: var(--font-reading); font-weight: 600; line-height: 1.5; }
.meta { display: flex; flex-wrap: wrap; gap: 2px 12px; color: var(--color-muted); font-size: 13px; line-height: 1.6; }
.details-button { flex-shrink: 0; padding-inline: 12px; }
.panel { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.details { padding-bottom: env(safe-area-inset-bottom); }
.details section { margin-top: 20px; }
.details h2 { margin: 0 0 8px; font-size: 14px; font-weight: 600; }
.details p { margin: 0; font-size: var(--font-reading); line-height: var(--line-reading); white-space: pre-wrap; overflow-wrap: anywhere; }
.close-session { margin-top: 24px; }
@media (max-width: 480px) {
  .head { gap: 8px; padding: 10px 12px; }
  .head > .ava { display: none; }
}
</style>
