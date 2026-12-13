import { newIdempotencyKey } from '../utils/idempotencyKey.ts'
import { getToken } from '../utils/token.ts'
import type { AuthKind, ConsultWsClientFrame, ConsultWsServerFrame, Schema } from '../api/types.ts'

/**
 * 问诊 WebSocket 连接与会话同步状态联合类型。
 *
 * 顶替与鉴权拒绝终止连接。网络故障采用有限退避，恢复联网或手动点击后可再尝试。
 */
export type ConsultConnState =
  | 'connect'
  | 'open'
  | 'close'
  | 'error'
  | 'replaced'
  | 'failed'
  | 'sync-failed'

interface ConsultSocketOptions {
  kind?: AuthKind
  onFrame?: (frame: ConsultWsServerFrame) => void
  onState?: (state: ConsultConnState) => void
}

interface PendingAck {
  resolve: (msg: Schema<'ConsultMessageVo'>) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
}

function isPlainRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
}

function hasNumber(record: Record<string, unknown>, key: string): boolean {
  const val = record[key]
  return typeof val === 'number' && Number.isFinite(val)
}

function hasString(record: Record<string, unknown>, key: string): boolean {
  return typeof record[key] === 'string'
}

type FrameType = ConsultWsServerFrame['type']
type FrameValidator = (r: Record<string, unknown>) => boolean

const FRAME_VALIDATORS = {
  READY: (r: Record<string, unknown>) => hasString(r, 'name'),
  HISTORY: (r: Record<string, unknown>) => hasNumber(r, 'sessionId') && Array.isArray(r.messages),
  MSG: (r: Record<string, unknown>) => isPlainRecord(r.message),
  ACK: (r: Record<string, unknown>) =>
    hasNumber(r, 'sessionId') && hasString(r, 'requestId') && isPlainRecord(r.message),
  READ: (r: Record<string, unknown>) =>
    hasNumber(r, 'sessionId') && Array.isArray(r.readMessageIds) && hasString(r, 'role'),
  PRESENCE: (r: Record<string, unknown>) => hasNumber(r, 'sessionId') && typeof r.doctorOnline === 'boolean',
  SESSION: (r: Record<string, unknown>) => hasNumber(r, 'sessionId') && hasNumber(r, 'status'),
  MESSAGE_VISIBILITY: (r: Record<string, unknown>) =>
    hasNumber(r, 'sessionId') && hasNumber(r, 'messageId') && hasNumber(r, 'hidden'),
  MODERATION: (r: Record<string, unknown>) => hasNumber(r, 'sessionId') && hasNumber(r, 'moderateStatus'),
  ERROR: (r: Record<string, unknown>) => hasString(r, 'msg'),
  PONG: () => true
} satisfies Record<FrameType, FrameValidator>

function isFrameType(value: string): value is FrameType {
  // 原因: 只认自有属性，避免 toString、constructor 等原型链键名被当成合法帧类型
  return Object.hasOwn(FRAME_VALIDATORS, value)
}

// 原因: 逐帧静态分派，不用载荷里的 type 做方法名索引调用；漏掉帧类型时返回值类型检查会失败
function validateFrame(type: FrameType, r: Record<string, unknown>): boolean {
  switch (type) {
    case 'READY':
      return FRAME_VALIDATORS.READY(r)
    case 'HISTORY':
      return FRAME_VALIDATORS.HISTORY(r)
    case 'MSG':
      return FRAME_VALIDATORS.MSG(r)
    case 'ACK':
      return FRAME_VALIDATORS.ACK(r)
    case 'READ':
      return FRAME_VALIDATORS.READ(r)
    case 'PRESENCE':
      return FRAME_VALIDATORS.PRESENCE(r)
    case 'SESSION':
      return FRAME_VALIDATORS.SESSION(r)
    case 'MESSAGE_VISIBILITY':
      return FRAME_VALIDATORS.MESSAGE_VISIBILITY(r)
    case 'MODERATION':
      return FRAME_VALIDATORS.MODERATION(r)
    case 'ERROR':
      return FRAME_VALIDATORS.ERROR(r)
    case 'PONG':
      return FRAME_VALIDATORS.PONG()
  }
}

/**
 * 在运行期校验未知 JSON 载荷是否为合法的 ConsultWsServerFrame。
 *
 * 按 11 种服务端帧判别标签逐一校验必需字段类型，拦截残缺或未定义帧防止下游解包异常。
 */
export function isServerFrame(raw: unknown): raw is ConsultWsServerFrame {
  if (!isPlainRecord(raw) || typeof raw.type !== 'string') return false
  if (!isFrameType(raw.type)) return false
  return validateFrame(raw.type, raw)
}

const TERMINAL_CLOSE_REASONS = new Set(['unauthorized', 'forbidden', 'account disabled', 'unauthenticated'])

/**
 * 图文问诊 WebSocket 客户端（用户端与医生工作台共用）。
 *
 * 握手 URL 不附带凭据，建连后立即发送首帧 {@code AUTH} 完成鉴权与可选进房；
 * 仅在收到 {@code READY} 后开放业务发送与心跳，遇鉴权/权限终态或顶替时停止退避重连。
 */
export class ConsultSocket {
  private readonly kind: AuthKind
  private readonly onFrame: (frame: ConsultWsServerFrame) => void
  private readonly onState: (state: ConsultConnState) => void
  private room: number | null = null
  private ws: WebSocket | null = null
  private authenticated = false
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private pongTimer?: ReturnType<typeof setTimeout>
  private readonly onOnline = () => this.reconnect()
  private retry = 0
  private dead = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private readonly pending = new Map<string, PendingAck>()
  private sequence = 0

  constructor({ kind = 'client', onFrame, onState }: ConsultSocketOptions = {}) {
    this.kind = kind
    this.onFrame = onFrame ?? (() => {})
    this.onState = onState ?? (() => {})
    globalThis.addEventListener?.('online', this.onOnline)
  }

  get recoverable() { return !this.dead && !this.ws }

  reconnect(): void {
    if (!this.recoverable) return
    this.retry = 0
    this.connect()
  }

  buildUrl(): string {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    return `${proto}://${location.host}/api/ws/consult`
  }

  connect(sessionId?: number | null): void {
    if (sessionId) this.room = sessionId
    if (this.dead || this.ws) return
    if (!getToken(this.kind)) {
      this.dead = true
      this.onState('failed')
      return
    }
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.authenticated = false
    this.onState('connect')
    const ws = new WebSocket(this.buildUrl())
    this.ws = ws
    const current = () => !this.dead && this.ws === ws
    ws.onopen = () => {
      if (!current()) return
      ws.send(JSON.stringify({
        type: 'AUTH',
        token: getToken(this.kind),
        sessionId: this.room ?? undefined
      }))
    }
    ws.onmessage = (e: MessageEvent) => {
      if (!current()) return
      this.handleMessage(e.data)
    }
    ws.onclose = (e: CloseEvent) => {
      if (!current()) return
      this.handleClose(e.reason)
    }
    ws.onerror = () => {
      if (current()) this.onState('error')
    }
  }

  private handleMessage(rawData: unknown): void {
    let parsed: unknown
    try {
      parsed = JSON.parse(String(rawData))
    } catch {
      return
    }
    if (!isServerFrame(parsed)) return
    if ((parsed.type === 'ACK' || parsed.type === 'ERROR') && parsed.requestId) {
      const request = this.pending.get(parsed.requestId)
      if (request) {
        clearTimeout(request.timer)
        this.pending.delete(parsed.requestId)
        if (parsed.type === 'ACK') request.resolve(parsed.message)
        else request.reject(new Error(parsed.msg || '发送失败'))
        return
      }
    }
    if (parsed.type === 'PONG') clearTimeout(this.pongTimer)
    if (parsed.type === 'READY') {
      this.authenticated = true
      this.retry = 0
      this.onState('open')
      this.startPing()
    }
    if (parsed.type === 'HISTORY') {
      if (parsed.sessionId !== this.room) return
    }
    this.onFrame(parsed)
  }

  private handleClose(reason: string): void {
    this.ws = null
    this.authenticated = false
    this.rejectPending()
    this.stopPing()
    if (reason === 'replaced') {
      this.dead = true
      this.onState('replaced')
      return
    }
    if (TERMINAL_CLOSE_REASONS.has(reason)) {
      this.dead = true
      this.onState('failed')
      return
    }
    if (this.retry >= 6) {
      this.onState('failed')
      return
    }
    this.onState('close')
    const wait = Math.min(12000, 500 * 2 ** this.retry++)
    this.timer = setTimeout(() => this.connect(), wait)
  }

  startPing(): void {
    this.stopPing()
    // 原因: 空闲连接会被代理中间层切断，需每 15 秒发送 PING 保活
    this.pingTimer = setInterval(() => {
      const peer = this.ws
      this.send({ type: 'PING' })
      this.pongTimer = setTimeout(() => {
        if (peer && this.ws === peer) {
          peer.close()
          this.handleClose('')
        }
      }, 10000)
    }, 15000)
  }

  stopPing(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer)
    clearTimeout(this.pongTimer)
    this.pingTimer = null
  }

  send(payload: ConsultWsClientFrame): boolean {
    if (this.authenticated && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload))
      return true
    }
    return false
  }

  chatConfirmed(content: string, msgType: Schema<'ConsultMsgType'> = 'TEXT',
                clientMessageId = newIdempotencyKey(), serviceItemId?: number): Promise<Schema<'ConsultMessageVo'>> {
    if (!this.authenticated) {
      return Promise.reject(new Error('连接尚未完成鉴权'))
    }
    if (this.ws?.readyState !== WebSocket.OPEN || this.room === null) {
      return Promise.reject(new Error('连接已断开，消息未发送'))
    }
    const sessionId = this.room
    const requestId = String(++this.sequence)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId)
        reject(Object.assign(new Error('尚未收到保存回执，请核对聊天记录'), { uncertain: true }))
      }, 10000)
      this.pending.set(requestId, { resolve, reject, timer })
      if (!this.send({ type: 'CHAT', sessionId, msgType, content, requestId, clientMessageId, serviceItemId })) this.rejectPending()
    })
  }

  rejectPending(): void {
    for (const request of this.pending.values()) {
      clearTimeout(request.timer)
      request.reject(Object.assign(new Error('连接已断开，请核对聊天记录'), { uncertain: true }))
    }
    this.pending.clear()
  }

  read(): boolean {
    if (this.room === null) return false
    return this.send({ type: 'READ', sessionId: this.room })
  }

  close(): void {
    globalThis.removeEventListener?.('online', this.onOnline)
    this.rejectPending()
    this.dead = true
    this.authenticated = false
    this.stopPing()
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.ws?.close()
    this.ws = null
  }
}
