<script setup lang="ts">
import { confirmation } from '@/utils/confirmation'
import ImagePicker from './ImagePicker.vue'
import EmptyState from '@/components/EmptyState.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, toRef, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Calendar, Picture, Top, ZoomIn } from '@element-plus/icons-vue'
import { draftStore } from '@/utils/drafts'
import { imageViewer } from '@/utils/imageViewer'
import { prepareImage, imageError } from '@/utils/imagePreprocess'
import { listServices, type ServiceItem } from '@/composables/nearby'
import { revokeReferral } from '@/composables/referrals'
import { clearFileUrls } from '@/api/fileUrls'
import { uploadFile } from '@/api/common'
import type { ConsultMessageVo, QueryParams, Schema } from '@/api/types'
import { toClock, toDate, toDateTime } from '@/utils/format'
import { closeImageViewerFor, openImageViewer } from '@/utils/imageViewer'
import { ConsultSocket } from '@/realtime/consultSocket'
import {
  createConsultPanelController,
  resolveChatEmptyView,
  type ConsultKind,
  type ConsultPreviewOwner
} from '@/domain/consultPanelState'
import ChatSkeleton from '@/components/ChatSkeleton.vue'
import StatusChip from '@/components/StatusChip.vue'

const emit = defineEmits<{
  statusChanged: [payload: unknown]
  presenceChanged: [payload: unknown]
}>()

const props = withDefaults(defineProps<{
  account?: number
  revalidate: () => Promise<void>
  sessionId: number
  kind?: ConsultKind
  closed?: boolean
  peerLabel?: string
  previewOwner?: ConsultPreviewOwner
  doctorId?: number | null
  petId?: number
  clinicId?: number | null
  accepted?: boolean
  fetchMessages: (
    sessionId: number,
    query?: QueryParams<'/client/consult/{id}/messages', 'get'>
  ) => Promise<Schema<'PageResultConsultMessageVo'>>
}>(), {
  kind: 'client',
  closed: false,
  peerLabel: '医生',
  previewOwner: null,
  doctorId: null
})

const box = ref<HTMLElement | null>(null)
const previewOwner: ConsultPreviewOwner = props.previewOwner ?? Symbol('consult-preview')

const near = ref(true)
const incoming = ref(0)
const checking = ref(false)
const deliveryStore = draftStore(props.kind, props.account, 'delivery:' + props.sessionId)
let restoring = false
const chatDraft = draftStore(props.kind, props.account, 'chat:' + props.sessionId)
const preview = ref('')
const selection = shallowRef<File>()
const sendingPhoto = ref(false)
const serviceItems = ref<ServiceItem[]>([])
const serviceItemId = ref<number>()
async function reloadServices() {
  serviceItems.value = await listServices().catch(() => [])
}
const revoking = ref(false)
async function revoke(id: number) {
  if (revoking.value) return
  const session = props.sessionId
  const account = props.account
  revoking.value = true
  try {
    const accepted = await confirmation.ask('停止向本次到院医生共享问诊小结？', '撤销共享')
    if (!accepted || disposed || session !== props.sessionId || account !== props.account) return
    await revokeReferral(id)
    ElMessage.success('已停止共享本次小结')
  } finally { revoking.value = false }
}
function referral(m: ConsultMessageVo) {
  return { petId: props.petId, referralId: m.serviceItemId ? m.id : undefined, serviceItemId: m.serviceItemId ?? undefined }
}
type Pending = { key: number; clientMessageId?: string; serviceItemId?: number; content: string; type: Schema<'ConsultMsgType'>; state: '发送中' | '发送失败' | '结果待核对' }
const outbox = ref<Pending[]>([])
let sequence = 0
function dismiss(key: number) { outbox.value = outbox.value.filter(row => row.key !== key) }
function pending(content: string, type: Pending['type'], clientMessageId: string, serviceItemId?: number) {
  const key = --sequence
  outbox.value.push({ key, content, type, clientMessageId, serviceItemId, state: '发送中' })
  void scrollBottom()
  return (error?: unknown) => {
    const row = outbox.value.find(m => m.key === key)
    if (!row || !error) return dismiss(key)
    const uncertain = error instanceof Error && 'uncertain' in error
    row.state = uncertain ? '结果待核对' : '发送失败'
    if (uncertain && historyReady.value) void synchronize()
  }
}

async function synchronize() {
  if (checking.value) return
  checking.value = true
  const sock = ctrl.getSock()
  try {
    const page = await props.fetchMessages(props.sessionId, { pageNum: 1, pageSize: 20 })
    if (sock === ctrl.getSock() && historyReady.value) {
      const messages = [...page.records].reverse()
      ctrl.onFrame({ type: 'HISTORY', sessionId: props.sessionId, messages })
    }
  } catch {
    // 原因: 网络失败时继续保留待核对提示
  } finally { checking.value = false }
}

let disposed = false
async function retrySync() {
  if (checking.value || state.value !== 'sync-failed') return
  checking.value = true
  try {
    await props.revalidate()
    await nextTick()
    if (disposed || state.value !== 'sync-failed') return
    const text = draft.value
    const note = ctrl.suggestNote.value
    restoring = true
    ctrl.openConsult()
    draft.value = text
    ctrl.suggestNote.value = note
  } catch {
    // 原因: 核对会话失败时保留当前输入和重试入口
  } finally {
    restoring = false
    checking.value = false
  }
}

async function retry(row: Pending) {
  if (row.state === '发送中' || !historyReady.value || roomClosed.value) return
  dismiss(row.key)
  try { await ctrl.retry(row.content, row.type, row.clientMessageId, row.serviceItemId) } catch {
    // 原因: 失败原因和操作由新生成的消息气泡展示
  }
}

function onScroll() {
  const el = box.value
  if (!el || !historyReady.value) return
  const wasNear = near.value
  near.value = el.scrollHeight - el.clientHeight - el.scrollTop <= 120
  if (near.value && (!wasNear || incoming.value)) {
    incoming.value = 0
    ctrl.markReadIfSeen()
  }
}

async function scrollBottom(): Promise<void> {
  await nextTick()
  if (box.value) box.value.scrollTop = box.value.scrollHeight
}

const ctrl = createConsultPanelController({
  getProps: () => ({
    sessionId: props.sessionId,
    kind: props.kind,
    closed: props.closed,
    peerLabel: props.peerLabel,
    previewOwner,
    doctorId: props.doctorId
  }),
  emit: (event, payload) => {
    if (event === 'statusChanged') emit('statusChanged', payload)
    else emit('presenceChanged', payload)
  },
  notify: ElMessage,
  uploadFile: async (file, kind) => {
    const image = await prepareImage(file).catch(error => {
      ElMessage.error('无法读取图片，请重新选择')
      throw error
    })
    return uploadFile(image, kind, 'MESSAGE', props.clinicId)
  },
  pending,
  serviceItemId: () => serviceItemId.value,
  canRead: () => near.value,
  onIncoming: () => { incoming.value++ },
  revalidate: () => props.revalidate(),
  fetchMessages: (sessionId, query) => props.fetchMessages(sessionId, query),
  createSocket: (options) => new ConsultSocket({
    ...options,
    onFrame: frame => {
      if (frame.type === 'MODERATION' || frame.type === 'MESSAGE_VISIBILITY' || frame.type === 'HISTORY') clearFileUrls()
      options.onFrame(frame)
    }
  }),
  openImageViewer: (urls, index, options) => openImageViewer(urls, index, { ...options, errorHint: '请检查网络，或让对方重新发送' }),
  closeImageViewerFor,
  toDateTime,
  getDoc: () => globalThis.document,
  onScrollBottom: () => { void scrollBottom() },
  getScrollMetrics: () => ({ height: box.value?.scrollHeight || 0, top: box.value?.scrollTop || 0 }),
  restoreScrollAnchor: async (oldHeight, oldTop) => {
    await nextTick()
    if (box.value) box.value.scrollTop = oldTop + box.value.scrollHeight - oldHeight
  },
  box: <T>(initial: T) => shallowRef<T>(initial)
})

const rows = toRef(ctrl.rows, 'value')
const hasMore = toRef(ctrl.hasMore, 'value')
const historyReady = toRef(ctrl.historyReady, 'value')
const online = toRef(ctrl.online, 'value')
const state = toRef(ctrl.state, 'value')
const loadingMore = toRef(ctrl.loadingMore, 'value')
const draft = toRef(ctrl.draft, 'value')
const sending = toRef(ctrl.sending, 'value')
const suggestOpen = toRef(ctrl.suggestOpen, 'value')
const suggestNote = toRef(ctrl.suggestNote, 'value')
const suggesting = toRef(ctrl.suggesting, 'value')
const serverClosed = toRef(ctrl.serverClosed, 'value')
const moderated = toRef(ctrl.moderated, 'value')
const { loadEarlier, openShot, send, suggest } = ctrl

const moreLabel = computed(() => `加载更早的消息（已载入 ${rows.value.length} 条）`)
const roomClosed = computed(() => props.closed || serverClosed.value)
const emptyView = computed(() => resolveChatEmptyView(state.value, historyReady.value, rows.value.length, moderated.value))
const presence = computed(() => {
  if (props.kind === 'admin' || roomClosed.value || !historyReady.value || state.value !== 'open') return ''
  return online.value ? `${props.peerLabel}在线` : `${props.peerLabel}暂时离线，可先留言`
})
watch(presence, (value) => emit('presenceChanged', value), { immediate: true })

const myRole = computed(() => ctrl.myRole())
const isMine = (m: ConsultMessageVo): boolean => m.senderRole === myRole.value

function showDate(i: number): boolean {
  const cur = toDate(rows.value[i]?.createTime)
  return i === 0 || toDate(rows.value[i - 1]?.createTime) !== cur
}

function onSendKeydown(event: Event | KeyboardEvent): void {
  // 原因: 输入法候选上屏同样触发 Enter，必须排除 isComposing 防误发半成品草稿
  if (!(event instanceof KeyboardEvent) || event.isComposing) return
  event.preventDefault()
  void send()
}

function pickImage(picked?: File) {
  if (!picked || roomClosed.value || sendingPhoto.value) return
  const error = imageError(picked)
  if (error) return ElMessage.warning(error)
  clearSelection()
  selection.value = picked
  preview.value = URL.createObjectURL(picked)
}

function clearSelection() {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = ''
  selection.value = undefined
}

async function confirmPhoto() {
  sendingPhoto.value = true
  try { await ctrl.sendImageFile(selection.value) } finally {
    sendingPhoto.value = false
    clearSelection()
  }
}

function grouped(i: number) {
  const prev = rows.value[i - 1]
  const m = rows.value[i]
  return !!prev && !!m && !showDate(i) && m.senderRole === prev.senderRole &&
    Date.parse(m.createTime || '') - Date.parse(prev.createTime || '') < 180000
}

function dateLabel(date?: string) {
  const now = new Date()
  if (toDate(date) === toDate(now.toISOString())) return '今天'
  now.setDate(now.getDate() - 1)
  return toDate(date) === toDate(now.toISOString()) ? '昨天' : toDate(date)
}

function restoreOutbox() {
  if (roomClosed.value) return
  const state = deliveryStore.read()
  if (!state) return
  restoring = true
  try {
    const items = JSON.parse(state.data) as Pending[]
    for (const item of items) {
      if (typeof item.content !== 'string' || !['TEXT', 'IMAGE', 'SUGGEST'].includes(item.type)) continue
      const status = item.state === '发送失败' ? '发送失败' : '结果待核对'
      outbox.value.push({ ...item, key: --sequence, state: status })
    }
  } catch { deliveryStore.remove() } finally { restoring = false }
}
watch(outbox, items => {
  if (restoring) return
  if (!items.length || roomClosed.value) deliveryStore.remove()
  else deliveryStore.save(JSON.stringify(items))
}, { deep: true, flush: 'sync' })
watch(rows, messages => {
  const delivered = new Set(messages.filter(isMine).map(m => m.clientMessageId).filter(Boolean))
  if (delivered.size) outbox.value = outbox.value.filter(m => !m.clientMessageId || !delivered.has(m.clientMessageId))
})
watch(historyReady, ready => {
  if (imageViewer.owner === previewOwner) imageViewer.suspended = !ready
})
watch(draft, value => { if (!restoring && !roomClosed.value) chatDraft.save(value) }, { flush: 'sync' })
watch(roomClosed, closed => {
  if (closed) {
    suggestOpen.value = false
    clearSelection()
    outbox.value = []
    draft.value = ''
    chatDraft.remove()
  }
}, { immediate: true })
onMounted(() => {
  ctrl.mount()
  void reloadServices()
  restoreOutbox()
  restoring = true
  draft.value = chatDraft.read()?.data || ''
  restoring = false
})
onBeforeUnmount(() => {
  disposed = true
  ctrl.unmount()
  clearSelection()
})
</script>

<template>
  <div class="room focus-room" @paste="pickImage($event.clipboardData?.files[0])" @dragover.prevent @drop.prevent="pickImage($event.dataTransfer?.files[0])" :class="{ 'client-room': kind === 'client', 'doctor-room': kind === 'admin' }">
    <div v-if="!historyReady || state !== 'open'" class="state" role="status">
      <StatusChip v-if="state === 'replaced'" tone="warning">此账号已在其他页面连接，请刷新后重新进入</StatusChip>
      <StatusChip v-else-if="state === 'failed'" tone="danger">连接已中断，请重新连接或登录</StatusChip>
      <StatusChip v-else-if="state === 'sync-failed'" tone="danger">会话同步失败</StatusChip>
      <StatusChip v-else-if="state === 'close'" tone="warning">连接断开，正在重连…</StatusChip>
      <StatusChip v-else tone="warning">正在同步会话…</StatusChip>
      <el-button v-if="state === 'sync-failed'" :loading="checking" link @click="retrySync">重新连接</el-button>
      <el-button v-if="state === 'failed' && ctrl.getSock()?.recoverable" link @click="ctrl.getSock()?.reconnect?.()">重新连接</el-button>
    </div>

    <div ref="box" @scroll.passive="onScroll"  class="box" tabindex="0" role="log" aria-label="问诊消息记录" :aria-busy="emptyView === 'skeleton'">
      <div v-if="hasMore" class="more">
        <el-button link :disabled="!historyReady" :loading="loadingMore" @click="loadEarlier">{{ moreLabel }}</el-button>
      </div>

      <template v-for="(m, i) in historyReady ? rows : []" :key="m.id">
        <p v-if="showDate(i)" class="sep">{{ dateLabel(m.createTime) }}</p>

        <div v-if="m.msgType === 'SYSTEM'" class="sys">{{ m.content }}</div>

        <div v-else class="msg" :class="{ mine: isMine(m) }">
          <div class="message-content">
            <div v-if="!grouped(i)" class="message-meta">
              <span>{{ m.senderName || (m.senderRole === 'DOCTOR' ? '医生' : '宠物主人') }}</span>
              <time>{{ toClock(m.createTime) }}</time>
              <span v-if="isMine(m)">{{ m.isRead ? '已读' : '已送达' }}</span>
            </div>
          <div class="bubble">
            <el-button v-if="m.msgType === 'IMAGE'" class="shot pc-control" aria-label="放大查看这张患部照片"
                    @click="openShot(m)">
              <img :src="$imageUrl(m.content)" class="pic" @load="near && scrollBottom()" alt="患部照片" loading="lazy" />
              <span class="hov"><el-icon :size="16"><ZoomIn /></el-icon></span>
            </el-button>
            <template v-else-if="m.msgType === 'SUGGEST'">
              <p class="sg-t">
                <el-icon><Calendar /></el-icon>
                {{ isMine(m) ? '已建议患者到院就诊' : '医生建议到院就诊' }}
              </p>
              <p v-if="m.content" class="sg-n">{{ m.content }}</p>
              <p v-if="m.serviceItemId">{{ serviceItems.find(i => i.id === m.serviceItemId)?.name }}</p>
              <template v-if="kind === 'client' && doctorId">
                <router-link :to="{ path: '/book/' + doctorId, query: referral(m) }">预约原医生</router-link>
                <router-link v-if="m.serviceItemId" :to="{ path: '/doctors', query: referral(m) }"> 查找附近医生</router-link>
                <el-button v-if="m.serviceItemId" link :disabled="revoking" @click="revoke(m.id)">撤销小结共享</el-button>
              </template>
            </template>
            <p v-else>{{ m.content }}</p>
          </div>
          </div>
        </div>
      </template>

      <div v-for="item in outbox" :key="item.key" class="msg mine">
        <div class="bubble" role="status">
          <p>{{ item.type === 'IMAGE' ? '图片' : item.content }}</p>
          <small>{{ item.state }}</small>
          <el-button v-if="item.state === '发送失败' || (item.state === '结果待核对' && item.clientMessageId)" link :disabled="!historyReady" @click="retry(item)">重发</el-button>
          <el-button v-if="item.state === '结果待核对'" link :loading="checking" :disabled="!historyReady" @click="synchronize">同步记录</el-button>
          <el-button v-if="item.state !== '发送中'" link @click="dismiss(item.key)">移除提示</el-button>
        </div>
      </div>
      <ChatSkeleton v-if="emptyView === 'skeleton'" />
      <EmptyState v-else-if="emptyView === 'empty' && !outbox.length" size="compact"
                :description="kind === 'client' ? '还没有消息，先说说宠物的情况' : (closed ? '暂无聊天记录' : '暂无消息，可先查看病情资料')" />
    </div>

    <el-button v-if="incoming" class="new-messages" @click="scrollBottom">{{ incoming }} 条新消息 ↓</el-button>
    <div class="editor">
      <div v-if="preview" class="photo-check">
        <img :src="preview" alt="待发送图片" height="72" />
        <el-button :disabled="sendingPhoto" @click="clearSelection">取消</el-button>
        <el-button :loading="sendingPhoto" :disabled="!historyReady" @click="confirmPhoto">确认发送</el-button>
      </div>
      <template v-if="roomClosed">
        <p class="pc-muted over">{{ kind === 'client' ? '本次问诊已结束，如需再问请到医生主页重新发起。' : '本次问诊已结束，可查看聊天记录与病情资料。' }}</p>
      </template>
      <div v-else class="reply-composer">
        <el-input v-model="draft" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" resize="none" maxlength="1000"
                  :aria-label="kind === 'client' ? '问诊消息' : '问诊回复'" :placeholder="kind === 'client' ? '描述宠物的情况…' : '输入回复，继续了解宠物的情况…'"
                  @keydown.enter.exact="onSendKeydown" />
        <div class="reply-tools">
          <ImagePicker :disabled="!historyReady" @pick="pickImage">
            <el-button tag="span" :disabled="!historyReady"><el-icon><Picture /></el-icon>图片</el-button>
          </ImagePicker>
          <el-button v-if="kind === 'admin' && accepted" :disabled="!historyReady" @click="suggestOpen = true"><el-icon><Calendar /></el-icon>建议到院</el-button>
          <el-dropdown v-if="kind === 'admin'" trigger="click" @command="draft = (draft + $event).slice(0, 1000)">
            <el-button>常用语</el-button>
            <template #dropdown><el-dropdown-menu>
              <el-dropdown-item v-for="phrase in ['症状出现多久了？', '最近食欲和精神状态如何？', '方便补充一张清晰的患处照片吗？']" :key="phrase" :command="phrase">{{ phrase }}</el-dropdown-item>
            </el-dropdown-menu></template>
          </el-dropdown>
          <span class="reply-hint pc-muted">Enter 发送 · Shift+Enter 换行</span>
          <span v-if="draft.length >= 900" class="reply-count pc-muted">{{ draft.length }} / 1000</span>
          <el-button class="send-button" type="primary" circle aria-label="发送消息" title="发送消息"
                     :disabled="!historyReady || !draft.trim() || sending" :loading="sending" @click="send"><el-icon v-if="!sending"><Top /></el-icon></el-button>
        </div>
      </div>

    </div>

    <el-dialog v-model="suggestOpen" title="建议到院预约" width="min(440px, 92vw)">
      <el-select v-model="serviceItemId" aria-label="到院服务项目" placeholder="选择到院服务项目">
        <el-option v-for="item in serviceItems" :key="item.id" :label="item.name" :value="item.id" />
      </el-select>
      <el-button v-if="!serviceItems.length" link @click="reloadServices">重新加载服务项目</el-button>
      <el-input v-model="suggestNote" type="textarea" :rows="3" maxlength="500" show-word-limit
                placeholder="想补充的话（选填），比如：建议明早空腹到院做个 B 超" />
      <template #footer>
        <el-button @click="suggestOpen = false">取消</el-button>
        <el-button type="primary" :loading="suggesting" :disabled="roomClosed || !historyReady || !serviceItemId" @click="suggest">发送建议</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.new-messages { align-self: center; }
.photo-check { display: flex; align-items: center; gap: 6px; }
.photo-check img { max-width: 35%; object-fit: contain; }
.focus-room .shot { min-height: 80px; }
.focus-room .reply-tools { flex-wrap: wrap; }
.message-content { display: contents; }
.room { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.state { display: flex; gap: 8px; align-items: center; padding-bottom: 8px; flex-wrap: wrap; }
.box {
  flex: 1; overflow-y: auto; background: var(--color-surface-soft); border: 1px solid var(--color-hairline);
  border-radius: var(--radius-md); padding: 16px 12px; min-height: 300px;
}
.more { text-align: center; margin-bottom: 8px; }
.sep { text-align: center; font-size: 13px; color: var(--color-muted); margin: 12px 0 8px; }
.sys {
  margin: 10px auto; max-width: 84%; text-align: center; font-size: 12px;
  color: var(--color-muted); background: var(--color-canvas);
  border-radius: var(--radius-full); padding: 4px 12px;
}
.msg { display: flex; gap: 8px; margin-bottom: 12px; }
.msg.mine { flex-direction: row-reverse; }
.ava { flex-shrink: 0; background: var(--color-surface-strong); color: var(--color-ink); }
.bubble {
  max-width: 74%; background: var(--color-canvas); border: 1px solid var(--color-hairline);
  border-radius: var(--radius-md); padding: 10px 12px;
}
/* 基础消息样式由下方会话主题统一覆盖。 */
.msg.mine .bubble {
  background: var(--color-ink); border-color: var(--color-ink); color: var(--color-on-primary);
}
.bubble p { margin: 0; font-size: 14px; line-height: 1.6; word-break: break-word; white-space: pre-wrap; }
.shot {
  position: relative; display: block; padding: 0; border: none; background: none;
  border-radius: var(--radius-sm); overflow: hidden; cursor: zoom-in;
}
.shot:focus-visible { outline: 2px solid var(--color-ink); outline-offset: 2px; }
.pic { max-width: 190px; border-radius: var(--radius-sm); display: block; }
.hov {
  position: absolute; inset: 0; display: grid; place-items: center; color: #fff;
  background: var(--color-overlay-soft); opacity: 0; transition: opacity .15s var(--ease); pointer-events: none;
}
.shot:focus-visible .hov { opacity: 1; }
@media (hover: hover) and (pointer: fine) {
  .shot:hover .hov { opacity: 1; }
}
.tm { display: block; margin-top: 4px; font-size: 13px; opacity: .72; text-align: right; }
.tm i { font-style: normal; margin-left: 4px; }
/* 到院建议保留预约入口。 */
.sg-t { margin: 0; font-size: 14px; font-weight: 600; display: flex; align-items: center; gap: 4px; }
.sg-n { margin: 6px 0 0; font-size: 14px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.bubble .el-button { margin-top: 8px; }
.editor { padding-top: 8px; }
.over { margin: 8px 0; text-align: center; }
.tools { display: flex; align-items: center; justify-content: space-between; margin-top: 8px; }

/* 两端共用阅读列、品牌气泡与回复区。 */
.focus-room { min-width: 0; }
.focus-room .state { flex-shrink: 0; padding: 8px 16px; }
.focus-room .state :deep(.chip) { height: auto; white-space: normal; line-height: 1.6; }
.focus-room .box { min-height: 0; border: 0; border-radius: 0; background: var(--color-canvas); padding: 20px max(20px, calc((100% - 820px) / 2)); overscroll-behavior: contain; }
.focus-room .box { --scrollbar-thumb: var(--color-muted); --scrollbar-track: transparent; scrollbar-width: thin; scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track); }
@media (prefers-contrast: more) {
  .focus-room .box { --scrollbar-thumb: var(--color-ink); --scrollbar-track: var(--color-canvas); }
}
@supports not (scrollbar-color: auto) {
  .focus-room .box { scrollbar-width: auto; }
  .focus-room .box::-webkit-scrollbar { width: 6px; }
  .focus-room .box::-webkit-scrollbar-track { background: var(--scrollbar-track); }
  .focus-room .box::-webkit-scrollbar-thumb { background: var(--scrollbar-thumb); border-radius: var(--radius-full); }
}
.focus-room .msg { margin-bottom: 28px; }
.focus-room .msg:last-child { margin-bottom: 0; }
.focus-room .message-content { display: flex; flex-direction: column; align-items: flex-start; width: fit-content; min-width: 0; max-width: 82%; }
.focus-room .mine .message-content { align-items: flex-end; }
.message-meta { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; font-size: 12px; color: var(--color-muted); flex-wrap: wrap; }
.mine .message-meta { justify-content: flex-end; }
.focus-room .bubble { width: fit-content; max-width: 100%; padding: 12px 16px; border: 1px solid color-mix(in srgb, var(--color-primary) 10%, var(--color-canvas)); border-radius: 18px; background: var(--color-surface-soft); }
.focus-room .mine .bubble { background: var(--color-primary-soft); border-color: color-mix(in srgb, var(--color-primary) 18%, var(--color-canvas)); color: var(--color-ink); }
.focus-room .bubble p { font-size: 16px; line-height: 1.85; overflow-wrap: anywhere; }
.focus-room .shot { width: fit-content; max-width: 100%; }
.focus-room .pic { width: 190px; max-width: 100%; max-height: 240px; object-fit: contain; }
.focus-room .sg-t { flex-wrap: wrap; }
.focus-room .sg-n { margin-top: 8px; }
.focus-room .sys { background: transparent; font-size: 12px; line-height: 1.6; }
.focus-room .editor { flex-shrink: 0; width: min(100%, 900px); margin-inline: auto; padding: 12px 20px max(12px, env(safe-area-inset-bottom)); background: var(--color-canvas); }
.reply-composer { padding: 18px 20px 14px; border: 1px solid var(--color-hairline); border-radius: 24px; box-shadow: 0 3px 10px rgb(0 0 0 / 3%); transition: border-color .15s; }
.reply-composer:focus-within { border-color: color-mix(in srgb, var(--color-primary) 40%, var(--color-canvas)); box-shadow: 0 0 0 3px var(--color-primary-soft); }
.focus-room .reply-composer :deep(.el-textarea__inner) { padding: 0; font-size: 16px; line-height: 1.7; box-shadow: none; background: transparent; }
.focus-room .reply-composer :deep(.el-textarea__inner:focus) { outline: none; box-shadow: none; }
.reply-tools { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 12px; }
.reply-tools .el-button { margin: 0; border-radius: var(--radius-full); font-size: 13px; padding: 7px 12px; }
.reply-tools .el-icon { margin-right: 6px; }
.reply-tools .send-button { margin-left: auto; width: 36px; height: 36px; padding: 0; flex-shrink: 0; }
.reply-tools .send-button .el-icon { margin: 0; font-size: 20px; }
.reply-hint { margin-left: auto; font-size: 12px; }
.reply-count { font-size: 12px; }
.focus-room .over { font-size: 14px; line-height: 1.7; }
@media (max-width: 700px) {
  .focus-room .box { padding: 16px 6px; }
  .focus-room .message-content { max-width: 92%; }
  .focus-room .bubble { padding: 10px 14px; }
  .focus-room .editor { padding: 8px 0 max(8px, env(safe-area-inset-bottom)); }
  .reply-composer { padding: 14px; border-radius: 20px; }
  .client-room .box { padding-inline: 16px; }
  .client-room .editor { padding-inline: 12px; }
  .reply-hint { display: none; }
}
@media (prefers-reduced-motion: reduce) { .reply-composer { transition: none; } }
</style>
