import { getToken } from './token.ts'
import type { AuthKind, ConsultWsClientFrame, ConsultWsServerFrame, Schema } from '../api/types.ts'

interface ConsultSocketOptions {
  kind?: AuthKind
  onFrame?: (frame: ConsultWsServerFrame) => void
  onState?: (state: string) => void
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

const FRAME_VALIDATORS: Record<ConsultWsServerFrame['type'], (r: Record<string, unknown>) => boolean> = {
  READY: (r) => hasString(r, 'name'),
  HISTORY: (r) => hasNumber(r, 'sessionId') && Array.isArray(r.messages),
  MSG: (r) => isPlainRecord(r.message),
  ACK: (r) => hasNumber(r, 'sessionId') && hasString(r, 'requestId') && isPlainRecord(r.message),
  READ: (r) => hasNumber(r, 'sessionId') && Array.isArray(r.readMessageIds) && hasString(r, 'role'),
  PRESENCE: (r) => hasNumber(r, 'sessionId') && typeof r.doctorOnline === 'boolean',
  SESSION: (r) => hasNumber(r, 'sessionId') && hasNumber(r, 'status'),
  MESSAGE_VISIBILITY: (r) => hasNumber(r, 'sessionId') && hasNumber(r, 'messageId') && hasNumber(r, 'hidden'),
  MODERATION: (r) => hasNumber(r, 'sessionId') && hasNumber(r, 'moderateStatus'),
  ERROR: (r) => hasString(r, 'msg'),
  PONG: () => true
}

/**
 * 在运行期校验未知 JSON 载荷是否为合法的 ConsultWsServerFrame。
 *
 * 按 11 种服务端帧判别标签逐一校验必需字段类型，拦截残缺或未定义帧防止下游解包异常。
 */
export function isServerFrame(raw: unknown): raw is ConsultWsServerFrame {
  if (!isPlainRecord(raw) || typeof raw.type !== 'string') return false
  if (!Object.prototype.hasOwnProperty.call(FRAME_VALIDATORS, raw.type)) return false
  return FRAME_VALIDATORS[raw.type as ConsultWsServerFrame['type']](raw)
}

/**
 * 图文问诊 WebSocket 客户端（用户端与医生工作台共用）。
 *
 * 浏览器建连无法自定义请求头，token 仅能通过 query 传参；握手携带 sessionId 自动订阅。
 * 收到当前房间的 HISTORY 时清零重试计数并透传帧；指数退避重连上限 4 次，reason='replaced' 时直接终止。
 * chatConfirmed 仅在收到匹配 requestId 的 ACK 时 resolve；ERROR、断连/close 或 10s 超时均 reject 以便上层保留草稿。
 */
export class ConsultSocket {
  private readonly kind: AuthKind
  private readonly onFrame: (frame: ConsultWsServerFrame) => void
  private readonly onState: (state: string) => void
  private room: number | null = null
  private ws: WebSocket | null = null
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private retry = 0
  private dead = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private readonly pending = new Map<string, PendingAck>()
  private sequence = 0

  constructor({ kind = 'client', onFrame, onState }: ConsultSocketOptions = {}) {
    this.kind = kind
    this.onFrame = onFrame ?? (() => {})
    this.onState = onState ?? (() => {})
  }

  buildUrl(sessionId: number | null): string {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    let url = `${proto}://${location.host}/api/ws/consult?token=${encodeURIComponent(getToken(this.kind))}`
    if (sessionId) url += `&sessionId=${sessionId}`
    return url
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
    this.onState('connect')
    const ws = new WebSocket(this.buildUrl(this.room))
    this.ws = ws
    const current = () => !this.dead && this.ws === ws
    ws.onopen = () => {
      if (!current()) return
      this.onState('open')
      this.startPing()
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
    if (parsed.type === 'HISTORY') {
      if (parsed.sessionId !== this.room) return
      this.retry = 0
    }
    this.onFrame(parsed)
  }

  private handleClose(reason: string): void {
    this.ws = null
    this.rejectPending()
    this.stopPing()
    if (reason === 'replaced') {
      this.dead = true
      this.onState('replaced')
      return
    }
    if (this.retry >= 4) {
      this.dead = true
      this.onState('failed')
      return
    }
    this.onState('close')
    const wait = 500 * 2 ** this.retry++
    this.timer = setTimeout(() => this.connect(), wait)
  }

  startPing(): void {
    this.stopPing()
    // 原因: 空闲连接会被代理中间层切断，需每 30 秒发送 PING 保活
    this.pingTimer = setInterval(() => this.send({ type: 'PING' }), 30000)
  }

  stopPing(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer)
    this.pingTimer = null
  }

  send(payload: ConsultWsClientFrame): boolean {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload))
      return true
    }
    return false
  }

  chatConfirmed(content: string, msgType: Schema<'ConsultMsgType'> = 'TEXT'): Promise<Schema<'ConsultMessageVo'>> {
    if (this.ws?.readyState !== WebSocket.OPEN || this.room === null) {
      return Promise.reject(new Error('连接已断开，消息未发送'))
    }
    const sessionId = this.room
    const requestId = String(++this.sequence)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId)
        reject(new Error('尚未收到保存回执，请核对聊天记录后重试'))
      }, 10000)
      this.pending.set(requestId, { resolve, reject, timer })
      if (!this.send({ type: 'CHAT', sessionId, msgType, content, requestId })) this.rejectPending()
    })
  }

  rejectPending(): void {
    for (const request of this.pending.values()) {
      clearTimeout(request.timer)
      request.reject(new Error('连接已断开，请核对聊天记录后重试'))
    }
    this.pending.clear()
  }

  read(): boolean {
    if (this.room === null) return false
    return this.send({ type: 'READ', sessionId: this.room })
  }

  close(): void {
    this.rejectPending()
    this.dead = true
    this.stopPing()
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.ws?.close()
    this.ws = null
  }
}
