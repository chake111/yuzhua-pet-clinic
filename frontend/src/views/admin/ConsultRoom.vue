<script setup lang="ts">
import { hasRealAllergy } from '@/domain/allergy'
import { useAdminStore } from '@/stores/admin'
import ClinicalContext from './components/ClinicalContext.vue'
import EmptyState from '@/components/EmptyState.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { ArrowLeft, Document } from '@element-plus/icons-vue'
import type { ConsultSessionVo } from '@/api/types'
import { acceptConsult, closeConsult, consultDetail, consultMessages } from '@/api/admin'
import { SESSION_STATUS, text } from '@/utils/dict'
import { maskPhone } from '@/utils/format'
import { resolvePreviewOwner } from '@/domain/consultPanelState'
import ChatSkeleton from '@/components/ChatSkeleton.vue'
import ConsultPanel from '@/components/ConsultPanel.vue'
import ImageGallery from '@/components/ImageGallery.vue'
import LoadFailure from '@/components/LoadFailure.vue'

const store = useAdminStore()
const route = useRoute()
const id = Number(route.params.id)
const previewOwner = resolvePreviewOwner('admin', id)
const session = ref<ConsultSessionVo | null>(null)
const failed = ref(false)
const loading = ref(true)
const busy = ref(false)
const finishOpen = ref(false)
const summary = ref('')
const detailsOpen = ref(false)
const clinical = ref<InstanceType<typeof ClinicalContext>>()
let revision = 0
const phone = ref(window.innerWidth <= 700)
const viewportHeight = ref<string | undefined>(undefined)
const closed = computed(() => session.value?.status === 2 || Boolean(session.value?.moderateStatus))

function resizeLayout(): void {
  phone.value = window.innerWidth <= 700
  if (window.visualViewport?.scale === 1) viewportHeight.value = `${window.visualViewport.height}px`
}
onBeforeUnmount(() => {
  window.removeEventListener('resize', resizeLayout)
  window.visualViewport?.removeEventListener('resize', resizeLayout)
  window.visualViewport?.removeEventListener('scroll', resizeLayout)
})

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

function changed(payload: unknown) {
  const event = payload as {status?: ConsultSessionVo['status']; moderateStatus?: ConsultSessionVo['moderateStatus']}
  if (session.value) {
    if (event.status != null) session.value.status = event.status
    if (event.moderateStatus != null) session.value.moderateStatus = event.moderateStatus
  }
  if (event.moderateStatus || event.status === 2) {
    detailsOpen.value = false
    finishOpen.value = false
  }
  void load()
  void store.refreshUnread().catch(() => {})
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

async function accept(): Promise<void> {
  busy.value = true
  try {
    await acceptConsult(id)
    ElMessage.success('已接诊，可以开始沟通了')
    await load()
  } finally {
    busy.value = false
  }
}

async function finish(): Promise<void> {
  busy.value = true
  try {
    await closeConsult(id, { summary: summary.value.trim() })
    if (session.value) session.value.status = 2
    ElMessage.success('本次问诊已结束')
    finishOpen.value = false
    await load()
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  resizeLayout()
  window.addEventListener('resize', resizeLayout)
  window.visualViewport?.addEventListener('resize', resizeLayout)
  window.visualViewport?.addEventListener('scroll', resizeLayout)
  void load()
})
</script>

<template>
  <div class="consult-page" :style="{ '--chat-viewport': viewportHeight }">
    <header class="head">
      <router-link to="/admin/consult" custom v-slot="{ href, navigate }">
        <el-button tag="a" :href="href" text class="back" aria-label="返回问诊列表" @click="navigate">
          <el-icon :size="20"><ArrowLeft /></el-icon>
        </el-button>
      </router-link>
      <div class="identity">
        <h1>{{ session ? (session.petName || '未命名宠物') : '在线问诊' }}</h1>
        <template v-if="session">
          <span class="pc-muted">主人 · {{ session.userNickname || '未命名用户' }}</span>
          <span class="session-status" role="status">{{ text(SESSION_STATUS, session.status) }}</span>
        </template>
      </div>
      <template v-if="session">
        <el-button text class="details-button" @click="detailsOpen = true"><el-icon><Document /></el-icon>{{ closed ? '资料与小结' : '病情资料' }}</el-button>
        <el-button v-if="session.status === 0 && !closed" type="primary" :loading="busy" @click="accept">
          接诊
        </el-button>
        <el-button v-if="!closed" :disabled="busy" @click="finishOpen = true">结束问诊</el-button>
      </template>
    </header>

    <div class="workspace">
      <section class="panel" aria-label="问诊沟通" :aria-busy="!session && loading">
        <ClinicalContext ref="clinical" v-if="session?.status === 1 && (session.moderateStatus ?? 0) === 0 && session.petId"
                         :key="id" :pet-id="session.petId" :session-id="id" />
        <LoadFailure v-if="!session && failed" @retry="load" />
        <ChatSkeleton v-else-if="!session && loading" shell kind="admin" />
        <ConsultPanel v-else-if="session" :clinic-id="session.clinicId" :accepted="session.status === 1" :key="id" :revalidate="revalidate" :account="store.user?.id" :session-id="id" kind="admin" :closed="closed" peer-label="宠物主人"
                      :preview-owner="previewOwner" :fetch-messages="consultMessages" @status-changed="changed" />
        <EmptyState v-else description="找不到这个会话，或它不属于你">
          <router-link to="/admin/consult" custom v-slot="{ href, navigate }">
            <el-button tag="a" :href="href" type="primary" @click="navigate">返回列表</el-button>
          </router-link>
        </EmptyState>
      </section>
      <el-drawer v-if="session" v-model="detailsOpen" title="病情资料" :direction="phone ? 'btt' : 'rtl'"
                 :size="phone ? 'auto' : '400px'" :style="phone ? { maxHeight: '80dvh', borderRadius: '16px 16px 0 0' } : {}">
        <div id="consult-details" class="details-body">
          <section v-if="clinical?.pet" class="detail-section">
            <h2>{{ clinical.pet.species }} · {{ clinical.pet.breed || '品种未填' }}</h2>
            <p>{{ clinical.pet.ageMonth == null ? '月龄未填' : clinical.pet.ageMonth + ' 个月' }} · {{ clinical.pet.weight == null ? '体重未填' : clinical.pet.weight + ' kg' }}</p>
            <p :class="{ allergy: hasRealAllergy(clinical.pet.allergy) }">过敏史 · {{ clinical.pet.allergy?.trim() || '未填写，请核实' }}</p>
            <p>既往病史 · {{ clinical.pet.medicalHistory || '未填写' }}</p>
            <el-button link @click="clinical.showHistory()">查看既往病历</el-button>
          </section>
          <section v-if="session.summary" class="detail-section summary">
            <h2>问诊小结</h2>
            <p>{{ session.summary }}</p>
          </section>
          <section class="detail-section">
            <h2>症状描述</h2>
            <p>{{ session.symptom || '未填写症状描述' }}</p>
          </section>
          <section v-if="session.images" class="detail-section">
            <h2>症状照片</h2>
            <ImageGallery :urls="session.images" :size="72" :gap="8" label="宠物主人上传的症状照片" :preview-owner="previewOwner" />
          </section>
          <section class="detail-section contact">
            <h2>联系方式</h2>
            <p>{{ maskPhone(session.userPhone) || '未填写' }}</p>
          </section>
        </div>
      </el-drawer>
    </div>

    <el-dialog v-if="session" v-model="finishOpen" title="结束问诊" width="min(440px, 92vw)">
      <p class="pc-muted dlg-tip">
        结束后将不能继续回复。
      </p>
      <el-input v-model="summary" type="textarea" :rows="3" maxlength="500" show-word-limit
                placeholder="记录本次沟通要点、观察事项及到院建议（选填）" />
      <template #footer>
        <el-button @click="finishOpen = false">取消</el-button>
        <el-button type="primary" :loading="busy" @click="finish">确认结束</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.detail-section .allergy { color: var(--color-danger); font-weight: 600; }
.consult-page { display: flex; flex-direction: column; height: calc(var(--chat-viewport, 100dvh) - 104px); min-height: 0; gap: 14px; background: var(--color-canvas); }
.head { display: flex; align-items: center; gap: 12px; flex-shrink: 0; flex-wrap: wrap; min-height: 44px; }
.head .el-button { margin: 0; }
.back { width: 32px; padding: 0; color: var(--color-muted); }
.identity { flex: 1; min-width: 100px; display: flex; align-items: baseline; flex-wrap: wrap; gap: 2px 12px; overflow-wrap: anywhere; }
.identity h1 { margin: 0; font-size: 21px; line-height: 1.35; font-weight: 650; }
.identity .session-status { display: inline-flex; align-items: center; gap: 12px; color: var(--color-muted); font-weight: 400; }
.session-status::before { content: ""; width: 1px; height: 12px; background: var(--color-hairline); }
.details-button .el-icon { margin-right: 6px; }
.identity > span { font-size: 13px; line-height: 1.5; }
.workspace { flex: 1; min-height: 0; display: flex; }
.panel { min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; flex: 1; background: var(--color-canvas); }
.detail-section + .detail-section { margin-top: 24px; }
.detail-section h2 { margin: 0 0 10px; font-size: 13px; font-weight: 500; color: var(--color-muted); }
.detail-section p { margin: 0; font-size: 15px; line-height: 1.8; white-space: pre-wrap; overflow-wrap: anywhere; }
.contact p { font-variant-numeric: tabular-nums; }
.summary { padding-bottom: 20px; border-bottom: 1px solid var(--color-hairline-soft); }
.summary h2 { color: var(--color-ink); font-weight: 600; }
.dlg-tip { margin: 0 0 10px; font-size: 13px; line-height: 1.7; }
@media (max-width: 700px) {
  .consult-page { height: calc(var(--chat-viewport, 100dvh) - 76px); gap: 10px; }
  .head { gap: 8px; }
  .identity { flex-basis: calc(100% - 48px); }
  .identity h1 { font-size: 18px; }
  .head > .el-button { padding-inline: 8px; }
}
</style>
