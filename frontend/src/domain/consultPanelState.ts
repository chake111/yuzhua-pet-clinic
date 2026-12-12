import { newIdempotencyKey } from '../utils/idempotencyKey.ts'
import type { ConsultMessageVo, ConsultWsServerFrame, Schema } from '../api/types.ts'
import { reconcileHistory } from './reconcileHistory.ts'
import type { ConsultConnState } from '../realtime/consultSocket.ts'

export type ConsultKind = 'client' | 'admin'
export type ConsultPreviewOwner = string | symbol | null
export type ChatEmptyView = 'skeleton' | 'empty' | 'none'

export interface ConsultPanelPropsSnapshot {
  sessionId: number
  kind: ConsultKind
  closed: boolean
  peerLabel: string
  previewOwner: ConsultPreviewOwner
  doctorId: number | null
}

export interface StateBox<T> {
  value: T
}

export interface ConsultSocketLike {
  reconnect?: () => void
  readonly recoverable?: boolean
  connect(sessionId: number): void
  close(): void
  read(): boolean
  chatConfirmed(content: string, msgType: Schema<'ConsultMsgType'>, clientMessageId?: string, serviceItemId?: number): Promise<unknown>
}

export interface ConsultPanelDeps {
  revalidate?: () => Promise<void>
  canRead?: () => boolean
  onIncoming?: () => void
  serviceItemId?: () => number | undefined
  pending?: (content: string, type: Schema<'ConsultMsgType'>, clientMessageId: string, serviceItemId?: number) => (error?: unknown) => void
  getProps: () => ConsultPanelPropsSnapshot
  emit: (event: 'statusChanged' | 'presenceChanged', payload: unknown) => void
  notify: { warning: (msg: string) => void; error: (msg: string) => void; success: (msg: string) => void }
  uploadFile: (file: File, kind: ConsultKind) => Promise<{ url: string }>
  fetchMessages: (
    sessionId: number,
    query: { pageNum: number; pageSize: number; beforeId?: number; afterId?: number }
  ) => Promise<{ records: readonly ConsultMessageVo[]; total: number }>
  createSocket: (options: {
    kind: ConsultKind
    onFrame: (frame: ConsultWsServerFrame) => void
    onState: (state: ConsultConnState) => void
  }) => ConsultSocketLike
  openImageViewer: (
    urls: readonly string[],
    index: number,
    options: { captions: readonly string[]; title: string; owner: ConsultPreviewOwner }
  ) => void
  closeImageViewerFor: (owner: ConsultPreviewOwner) => void
  toDateTime: (value: string | undefined) => string
  getDoc?: () => {
    visibilityState?: string
    addEventListener?: (type: string, fn: () => void) => void
    removeEventListener?: (type: string, fn: () => void) => void
  } | undefined
  onScrollBottom?: () => void
  getScrollMetrics?: () => { height: number; top: number }
  restoreScrollAnchor?: (oldHeight: number, oldTop: number) => Promise<void> | void
  box?: <T>(initial: T) => StateBox<T>
}

export function resolvePreviewOwner(role: ConsultKind, sessionId: number): string {
  return `${role}:consult:${sessionId}`
}

export function resolveChatEmptyView(
  state: ConsultConnState,
  historyReady: boolean,
  rowCount: number,
  moderated: boolean
): ChatEmptyView {
  if (rowCount > 0) return 'none'
  if (moderated || state === 'failed' || state === 'sync-failed' || state === 'replaced') return 'none'
  if (historyReady) return 'empty'
  return 'skeleton'
}

export function mergeConsultMessages<T extends { id: number; isRead?: number }>(
  existing: readonly T[],
  incoming: readonly T[],
  hiddenIds?: ReadonlySet<number>,
  confirmedReadIds?: ReadonlySet<number>
): T[] {
  const byId = new Map<number, T>()
  for (const item of existing) {
    byId.set(item.id, item)
  }
  for (const item of incoming) {
    if (!item || item.id == null || hiddenIds?.has(item.id)) continue
    const old = byId.get(item.id)
    const confirmed = confirmedReadIds?.has(item.id) ? 1 : 0
    byId.set(item.id, { ...old, ...item, isRead: old?.isRead || item.isRead || confirmed })
  }
  return [...byId.values()].sort((a, b) => a.id - b.id)
}

export function prependConsultRecords<T extends { id: number }>(
  existing: readonly T[],
  incomingDescending: readonly T[]
): T[] {
  return [...incomingDescending].reverse().concat(existing)
}

export function applyAckFrame(currentDraft: string, sentText: string): string {
  if (currentDraft === sentText) return ''
  if (currentDraft.startsWith(sentText)) return currentDraft.slice(sentText.length)
  return currentDraft
}

export function buildModerationPatch(moderateStatus: number): {
  serverClosed: boolean
  clearRows: boolean
  shouldStop: boolean
} {
  const moderated = moderateStatus !== 0
  return { serverClosed: moderated, clearRows: moderated, shouldStop: moderated }
}

export function applyHistorySnapshot<T extends ConsultMessageVo>(
  state: {
    currentRows: readonly T[]
    pendingRows: readonly T[]
    hiddenIds: ReadonlySet<number>
    confirmedReadIds: ReadonlySet<number>
  },
  incoming: readonly T[],
  pageSize = 20
): { rows: T[]; hasMore: boolean } {
  const confirmedRead = new Map<number, number>()
  for (const item of [...state.currentRows, ...state.pendingRows]) {
    if (item.isRead) confirmedRead.set(item.id, item.isRead)
  }
  const merged = mergeConsultMessages(
    mergeConsultMessages([], incoming, state.hiddenIds, state.confirmedReadIds),
    state.pendingRows,
    state.hiddenIds,
    state.confirmedReadIds
  )
  for (const item of merged) {
    const read = confirmedRead.get(item.id)
    if (read && !item.isRead) item.isRead = read
  }
  return { rows: merged, hasMore: incoming.length === pageSize }
}

interface InternalCtx {
  deps: ConsultPanelDeps
  pageSize: number
  rows: StateBox<ConsultMessageVo[]>
  hasMore: StateBox<boolean>
  historyReady: StateBox<boolean>
  online: StateBox<boolean>
  state: StateBox<ConsultConnState>
  loadingMore: StateBox<boolean>
  draft: StateBox<string>
  sending: StateBox<boolean>
  sendingImage: StateBox<boolean>
  suggestOpen: StateBox<boolean>
  suggestNote: StateBox<string>
  suggesting: StateBox<boolean>
  serverClosed: StateBox<boolean>
  moderated: StateBox<boolean>
  pageVisible: StateBox<boolean>
  confirmedReadIds: Set<number>
  hiddenIds: Set<number>
  pendingMessages: ConsultMessageVo[]
  epoch: number
  sock: ConsultSocketLike | null
  fallbackOwner: symbol
  resolveOwner: () => ConsultPreviewOwner
  myRole: () => 'DOCTOR' | 'USER'
  isRoomClosed: () => boolean
  markReadIfSeen: () => void
  stop: () => void
}

function readDocVisibility(deps: ConsultPanelDeps): boolean {
  const doc = deps.getDoc?.()
  // 原因: 测试与 SSR 环境无 document 时按前台可见处理
  return doc ? doc.visibilityState !== 'hidden' : true
}

function pushOrQueueMessage(ctx: InternalCtx, msg: ConsultMessageVo): boolean {
  if (!ctx.historyReady.value) {
    ctx.pendingMessages.push(msg)
    return false
  }
  const fresh = !ctx.rows.value.some(row => row.id === msg.id) && !ctx.hiddenIds.has(msg.id)
  ctx.rows.value = mergeConsultMessages(ctx.rows.value, [msg], ctx.hiddenIds, ctx.confirmedReadIds)
  if (fresh && ctx.deps.canRead?.() === false && msg.senderRole !== ctx.myRole()) ctx.deps.onIncoming?.()
  else if (fresh) ctx.deps.onScrollBottom?.()
  return true
}

function handleReadReceiptFrame(ctx: InternalCtx, frame: Schema<'ReadReceiptFrame'>): void {
  const peerRole = ctx.myRole() === 'USER' ? 'DOCTOR' : 'USER'
  const ids = frame.readMessageIds
  if (!Array.isArray(ids) || frame.sessionId !== ctx.deps.getProps().sessionId || frame.role !== peerRole) return
  const safeIds = ids.filter((id): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0)
  if (safeIds.length !== ids.length || safeIds.length > 200) return
  for (const id of safeIds) ctx.confirmedReadIds.add(id)
  for (const msg of [...ctx.rows.value, ...ctx.pendingMessages]) {
    if (msg.senderRole === ctx.myRole() && ctx.confirmedReadIds.has(msg.id)) msg.isRead = 1
  }
}

function handleVisibilityIncoming(ctx: InternalCtx, frame: Schema<'MessageVisibilityFrame'>): void {
  if (frame.messageId == null || frame.hidden == null) return
  const props = ctx.deps.getProps()
  if (frame.hidden === 1) {
    ctx.deps.closeImageViewerFor(ctx.resolveOwner())
    ctx.hiddenIds.add(frame.messageId)
    ctx.rows.value = ctx.rows.value.filter((m) => m.id !== frame.messageId)
    ctx.pendingMessages = ctx.pendingMessages.filter((m) => m.id !== frame.messageId)
    return
  }
  ctx.hiddenIds.delete(frame.messageId)
  if (!isMessageItem(frame.message) || frame.message.sessionId !== props.sessionId) return
  if (pushOrQueueMessage(ctx, frame.message) && frame.message.senderRole !== ctx.myRole()) {
    ctx.markReadIfSeen()
  }
}

function isMessageItem(message: ConsultMessageVo | undefined): message is ConsultMessageVo {
  return typeof message?.id === 'number'
}

function commitHistory(ctx: InternalCtx, messages: readonly ConsultMessageVo[]) {
  const snap = applyHistorySnapshot({
    currentRows: ctx.rows.value,
    pendingRows: ctx.pendingMessages,
    hiddenIds: ctx.hiddenIds,
    confirmedReadIds: ctx.confirmedReadIds
  }, messages, ctx.pageSize)
  const ids = new Set(snap.rows.map(m => m.id))
  if (ctx.rows.value.some(m => m.msgType === 'IMAGE' && !ids.has(m.id))) {
    ctx.deps.closeImageViewerFor(ctx.resolveOwner())
  }
  ctx.rows.value = snap.rows
  ctx.pendingMessages = []
  ctx.hasMore.value = snap.hasMore || messages.length > ctx.pageSize
  ctx.historyReady.value = true
  if (ctx.deps.canRead?.() !== false) ctx.deps.onScrollBottom?.()
  ctx.markReadIfSeen()
}

async function resync(ctx: InternalCtx, snapshot: readonly ConsultMessageVo[]) {
  const version = ++ctx.epoch
  const sid = ctx.deps.getProps().sessionId
  ctx.historyReady.value = false
  ctx.loadingMore.value = false
  try {
    await ctx.deps.revalidate?.()
    const messages = await reconcileHistory(ctx.rows.value, snapshot, async query => {
      if (version !== ctx.epoch) throw new Error('会话已切换')
      const page = await ctx.deps.fetchMessages(sid, { ...query, pageNum: 1 })
      return page.records.filter(m => isMessageItem(m) && m.sessionId === sid)
    })
    if (version === ctx.epoch) commitHistory(ctx, messages)
  } catch {
    if (version !== ctx.epoch) return
    ctx.stop()
    ctx.state.value = 'sync-failed'
  }
}

function createFrameHandlers(ctx: InternalCtx) {
  return {
    HISTORY: (f: Schema<'HistoryFrame'>) => {
      const messages = (f.messages ?? []).filter(isMessageItem)
      if (ctx.deps.revalidate && ctx.rows.value.length) void resync(ctx, messages)
      else commitHistory(ctx, messages)
    },
    MSG: (f: Schema<'MsgFrame'>) => {
      if (!isMessageItem(f.message) || f.message.sessionId !== ctx.deps.getProps().sessionId) return
      pushOrQueueMessage(ctx, f.message)
      if (f.message.senderRole !== ctx.myRole()) ctx.markReadIfSeen()
    },
    PRESENCE: (f: Schema<'PresenceFrame'>) => {
      ctx.online.value = !!f.doctorOnline
    },
    READ: (f: Schema<'ReadReceiptFrame'>) => handleReadReceiptFrame(ctx, f),
    SESSION: (f: Schema<'SessionFrame'>) => {
      if (f.status === 2) ctx.serverClosed.value = true
      if (isMessageItem(f.message)) pushOrQueueMessage(ctx, f.message)
      ctx.deps.emit('statusChanged', f)
    },
    MESSAGE_VISIBILITY: (f: Schema<'MessageVisibilityFrame'>) => handleVisibilityIncoming(ctx, f),
    MODERATION: (f: Schema<'ModerationFrame'>) => {
      const patch = buildModerationPatch(f.moderateStatus ?? 0)
      if (patch.serverClosed) ctx.serverClosed.value = true
      if (patch.clearRows) ctx.rows.value = []
      if (patch.shouldStop) {
        ctx.moderated.value = true
        ctx.stop()
      }
      ctx.deps.emit('statusChanged', f)
    },
    ERROR: (f: Schema<'ErrorFrame'>) => {
      if (!ctx.historyReady.value) {
        // 原因: HISTORY 初始化失败后连接已不可用，进入终止态并停掉重连
        ctx.stop()
        ctx.state.value = 'sync-failed'
        ctx.deps.notify.error(f.msg || '会话同步失败，请刷新页面重试')
        return
      }
      ctx.deps.notify.error(f.msg || '发送失败')
    }
  }
}

function canSendConsultMessage(ctx: InternalCtx, readyMessage: string): boolean {
  if (ctx.isRoomClosed()) {
    ctx.deps.notify.warning('问诊已结束')
    return false
  }
  if (!ctx.historyReady.value) {
    ctx.deps.notify.warning(readyMessage)
    return false
  }
  return true
}

async function deliver(ctx: InternalCtx, content: string, type: Schema<'ConsultMsgType'>,
                       clientMessageId = newIdempotencyKey(), serviceItemId?: number) {
  const socket = ctx.sock
  if (!socket) throw new Error('连接已断开')
  const complete = ctx.deps.pending?.(content, type, clientMessageId, serviceItemId)
  try {
    const message = await socket.chatConfirmed(content, type, clientMessageId, serviceItemId) as ConsultMessageVo | undefined
    if (socket === ctx.sock && isMessageItem(message) && message.sessionId === ctx.deps.getProps().sessionId) {
      pushOrQueueMessage(ctx, message)
    }
    complete?.()
  } catch (error) {
    complete?.(error)
    throw error
  }
}

async function sendTextMessage(ctx: InternalCtx): Promise<void> {
  if (!canSendConsultMessage(ctx, '会话尚未就绪，请稍后重试；连接已终止时请刷新页面')) return
  const sent = ctx.draft.value
  const content = sent.trim()
  if (!content || ctx.sending.value || !ctx.sock) return
  ctx.sending.value = true
  try {
    if (ctx.deps.pending) ctx.draft.value = ''
    await deliver(ctx, content, 'TEXT')
    if (!ctx.deps.pending) ctx.draft.value = applyAckFrame(ctx.draft.value, sent)
  } catch (error) {
    ctx.deps.notify.error(error instanceof Error ? error.message : '发送失败')
  } finally {
    ctx.sending.value = false
  }
}

async function sendImageMessage(ctx: InternalCtx, file: File | undefined): Promise<void> {
  if (!file || !canSendConsultMessage(ctx, '会话尚未就绪，请稍后重试') || ctx.sendingImage.value) return
  const version = ctx.epoch
  const sender = ctx.sock
  ctx.sendingImage.value = true
  try {
    const uploaded = await uploadSafely(ctx, file)
    if (!uploaded || version !== ctx.epoch || sender !== ctx.sock || ctx.isRoomClosed() || !sender) return
    await deliverImageMessage(ctx, uploaded.url)
  } finally {
    ctx.sendingImage.value = false
  }
}

async function sendSuggestMessage(ctx: InternalCtx): Promise<void> {
  if (!canSendConsultMessage(ctx, '会话尚未就绪，请稍后重试；连接已终止时请刷新页面')) return
  if (ctx.suggesting.value || !ctx.sock) return
  ctx.suggesting.value = true
  try {
    await deliver(ctx, ctx.suggestNote.value.trim(), 'SUGGEST', undefined, ctx.deps.serviceItemId?.())
    ctx.suggestOpen.value = false
    ctx.suggestNote.value = ''
    ctx.deps.notify.success('已发送到院建议')
  } catch (error) {
    ctx.deps.notify.error(error instanceof Error ? error.message : '发送失败')
  } finally {
    ctx.suggesting.value = false
  }
}

function createMessagingActions(ctx: InternalCtx) {
  return {
    send: () => sendTextMessage(ctx),
    sendImageFile: (file: File | undefined) => sendImageMessage(ctx, file),
    suggest: () => sendSuggestMessage(ctx)
  }
}

async function uploadSafely(ctx: InternalCtx, file: File): Promise<{ url: string } | null> {
  try {
    return await ctx.deps.uploadFile(file, ctx.deps.getProps().kind)
  } catch {
    // 原因: 上传失败的提示由请求层统一给出，这里直接中止避免重复弹窗
    return null
  }
}

async function deliverImageMessage(ctx: InternalCtx, url: string): Promise<void> {
  try {
    await deliver(ctx, url, 'IMAGE')
  } catch (error) {
    const reason = error instanceof Error ? error.message : '发送失败'
    ctx.deps.notify.error(`图片未发送：${reason}`)
  }
}

async function loadEarlierMessages(ctx: InternalCtx): Promise<void> {
  const first = ctx.rows.value[0]
  if (ctx.loadingMore.value || !ctx.historyReady.value || !ctx.hasMore.value || !first) return
  const version = ctx.epoch
  const sid = ctx.deps.getProps().sessionId
  ctx.loadingMore.value = true
  try {
    const page = await ctx.deps.fetchMessages(sid, { pageNum: 1, pageSize: ctx.pageSize, beforeId: first.id })
    if (version !== ctx.epoch || sid !== ctx.deps.getProps().sessionId) return
    const metrics = ctx.deps.getScrollMetrics?.() ?? { height: 0, top: 0 }
    const records = page.records.filter(isMessageItem)
    ctx.rows.value = mergeConsultMessages(ctx.rows.value, records, ctx.hiddenIds, ctx.confirmedReadIds)
    ctx.hasMore.value = records.length < page.total
    if (version === ctx.epoch) await ctx.deps.restoreScrollAnchor?.(metrics.height, metrics.top)
  } catch {
    // 原因: 请求层已弹出失败提示；保留游标与 hasMore 以便用户重试
  } finally {
    if (version === ctx.epoch) ctx.loadingMore.value = false
  }
}

function openShotViewer(ctx: InternalCtx, message: ConsultMessageVo): void {
  const props = ctx.deps.getProps()
  const shots = ctx.rows.value.filter((item) => item.msgType === 'IMAGE')
  const index = shots.findIndex((item) => item.id === message.id)
  if (index < 0) return
  const urls = shots.map((item) => String(item.content ?? ''))
  const captions = shots.map((item) => {
    const who = item.senderName || (item.senderRole === ctx.myRole() ? '我' : props.peerLabel)
    return `${who} 发送于 ${ctx.deps.toDateTime(item.createTime)}`
  })
  ctx.deps.openImageViewer(urls, index, { captions, title: '问诊患部照片', owner: ctx.resolveOwner() })
}

function createInitialCtx(deps: ConsultPanelDeps): InternalCtx {
  const box = deps.box ?? (<T>(initial: T): StateBox<T> => ({ value: initial }))
  const fallbackOwner = Symbol('consult-preview')
  const ctx: InternalCtx = {
    deps,
    pageSize: 20,
    rows: box<ConsultMessageVo[]>([]),
    hasMore: box(false),
    historyReady: box(false),
    online: box(false),
    state: box<ConsultConnState>('connect'),
    loadingMore: box(false),
    draft: box(''),
    sending: box(false),
    sendingImage: box(false),
    suggestOpen: box(false),
    suggestNote: box(''),
    suggesting: box(false),
    serverClosed: box(false),
    moderated: box(false),
    pageVisible: box(true),
    confirmedReadIds: new Set<number>(),
    hiddenIds: new Set<number>(),
    pendingMessages: [],
    epoch: 0,
    sock: null,
    fallbackOwner,
    resolveOwner: () => deps.getProps().previewOwner ?? fallbackOwner,
    myRole: () => (deps.getProps().kind === 'admin' ? 'DOCTOR' : 'USER'),
    isRoomClosed: () => deps.getProps().closed || ctx.serverClosed.value,
    markReadIfSeen: () => {
      // 原因: 后台标签页或断线重连 HISTORY 未渲染前不可发送 READ，避免替用户误标已读
      if (!ctx.pageVisible.value || !ctx.historyReady.value || deps.canRead?.() === false) return
      ctx.sock?.read()
    },
    stop: () => {
      deps.closeImageViewerFor(ctx.resolveOwner())
      ctx.epoch += 1
      ctx.sock?.close()
      ctx.sock = null
      ctx.loadingMore.value = false
      ctx.historyReady.value = false
      ctx.pendingMessages = []
    }
  }
  return ctx
}

function createConnectionActions(ctx: InternalCtx) {
  const handlers = createFrameHandlers(ctx)
  const onFrame = (frame: ConsultWsServerFrame): void => {
    if ('sessionId' in frame && frame.sessionId !== ctx.deps.getProps().sessionId) return
    switch (frame.type) {
      case 'HISTORY': return handlers.HISTORY(frame)
      case 'MSG': return handlers.MSG(frame)
      case 'PRESENCE': return handlers.PRESENCE(frame)
      case 'READ': return handlers.READ(frame)
      case 'SESSION': return handlers.SESSION(frame)
      case 'MESSAGE_VISIBILITY': return handlers.MESSAGE_VISIBILITY(frame)
      case 'MODERATION': return handlers.MODERATION(frame)
      case 'ERROR': return handlers.ERROR(frame)
      case 'READY':
      case 'ACK':
      case 'PONG': return
    }
    const exhaustive: never = frame
    return exhaustive
  }

  const onState = (nextState: ConsultConnState): void => {
    // 原因: ws.onerror 可能无后续 close 而单独触发，连接仍可用；改写 state 或清 historyReady 会锁死已读发送
    if (nextState === 'error') {
      ctx.online.value = false
      return
    }
    ctx.state.value = nextState
    if (nextState === 'connect') {
      ctx.hiddenIds.clear()
    } else if (nextState === 'replaced' || nextState === 'failed') {
      ctx.deps.closeImageViewerFor(ctx.resolveOwner())
    }
    if (nextState === 'open') return
    ctx.epoch += 1
    ctx.historyReady.value = false
    ctx.loadingMore.value = false
    ctx.pendingMessages = []
    ctx.online.value = false
  }

  const openConsult = (): void => {
    ctx.stop()
    ctx.confirmedReadIds.clear()
    ctx.hiddenIds.clear()
    ctx.serverClosed.value = false
    ctx.moderated.value = false
    ctx.rows.value = []
    ctx.hasMore.value = false
    ctx.online.value = false
    ctx.state.value = 'connect'
    ctx.draft.value = ''
    ctx.suggestOpen.value = false
    ctx.suggestNote.value = ''
    const sid = ctx.deps.getProps().sessionId
    if (!sid) return
    ctx.sock = ctx.deps.createSocket({ kind: ctx.deps.getProps().kind, onFrame, onState })
    ctx.sock.connect(sid)
  }

  return { onFrame, onState, openConsult }
}

export function createConsultPanelController(deps: ConsultPanelDeps) {
  const ctx = createInitialCtx(deps)
  const conn = createConnectionActions(ctx)
  const messaging = createMessagingActions(ctx)

  const onVisibilityChange = (): void => {
    ctx.pageVisible.value = readDocVisibility(deps)
    if (ctx.pageVisible.value) ctx.markReadIfSeen()
  }

  const mount = (): void => {
    ctx.pageVisible.value = readDocVisibility(deps)
    deps.getDoc?.()?.addEventListener?.('visibilitychange', onVisibilityChange)
    conn.openConsult()
  }

  const unmount = (): void => {
    deps.getDoc?.()?.removeEventListener?.('visibilitychange', onVisibilityChange)
    ctx.stop()
  }

  return {
    rows: ctx.rows,
    hasMore: ctx.hasMore,
    historyReady: ctx.historyReady,
    online: ctx.online,
    state: ctx.state,
    loadingMore: ctx.loadingMore,
    draft: ctx.draft,
    sending: ctx.sending,
    sendingImage: ctx.sendingImage,
    suggestOpen: ctx.suggestOpen,
    suggestNote: ctx.suggestNote,
    suggesting: ctx.suggesting,
    serverClosed: ctx.serverClosed,
    moderated: ctx.moderated,
    pageVisible: ctx.pageVisible,
    myRole: ctx.myRole,
    isRoomClosed: ctx.isRoomClosed,
    getSock: () => ctx.sock,
    onFrame: conn.onFrame,
    onState: conn.onState,
    openConsult: conn.openConsult,
    stop: ctx.stop,
    markReadIfSeen: ctx.markReadIfSeen,
    onVisibilityChange,
    mount,
    unmount,
    loadEarlier: () => loadEarlierMessages(ctx),
    openShot: (message: ConsultMessageVo) => openShotViewer(ctx, message),
    retry: (content: string, type: Schema<'ConsultMsgType'>, clientMessageId?: string, serviceItemId?: number) =>
      deliver(ctx, content, type, clientMessageId, serviceItemId),
    send: messaging.send,
    sendImageFile: messaging.sendImageFile,
    suggest: messaging.suggest
  }
}
