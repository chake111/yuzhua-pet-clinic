import { currentDemo, endDemo } from '../utils/demoPreset.ts'
import { toast } from '../utils/toast.ts'
import { clearToken, getToken } from '../utils/token.ts'
import { httpFailureAction } from './httpError.ts'
import type {
  AuthKind,
  HttpMethod,
  PathParams,
  PathsWithMethod,
  QueryParams,
  RequestBody,
  ResponseData,
  Schema
} from './types.ts'
import type { paths } from './schema.d.ts'

const BASE_URL = '/api'
const DEFAULT_TIMEOUT_MS = 20000

export interface HttpCallConfig {
  kind?: AuthKind
  silent?: boolean
  signal?: AbortSignal
  timeout?: number
  headers?: Record<string, string>
}

export interface RequestOptions<P extends keyof paths, M extends HttpMethod> extends HttpCallConfig {
  path?: PathParams<P, M>
  params?: QueryParams<P, M>
  data?: RequestBody<P, M>
}

interface BusinessError extends Error {
  code: number
}

function interpolatePath(urlTemplate: string, pathParams: unknown): string {
  if (!pathParams || typeof pathParams !== 'object') return urlTemplate
  let resolved = urlTemplate
  for (const [key, value] of Object.entries(pathParams)) {
    if (value !== undefined && value !== null) {
      resolved = resolved.replace(`{${key}}`, encodeURIComponent(String(value)))
    }
  }
  return resolved
}

function buildUrl(urlTemplate: string, pathParams: unknown, queryParams: unknown): string {
  const path = `${BASE_URL}${interpolatePath(urlTemplate, pathParams)}`
  if (!queryParams || typeof queryParams !== 'object') return path
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(queryParams)) {
    const items: unknown[] = Array.isArray(value) ? value : [value]
    for (const item of items) {
      if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
        search.append(key, String(item))
      }
    }
  }
  const qs = search.toString()
  return qs ? `${path}${path.includes('?') ? '&' : '?'}${qs}` : path
}

function resolveKind(url: string, cfg: HttpCallConfig): AuthKind {
  if (url.startsWith('/client/catalog/')) return currentDemo()?.kind ?? 'client'
  return cfg.kind ?? (url.startsWith('/admin') ? 'admin' : 'client')
}

function buildRequestInit(
  method: string,
  data: unknown,
  cfg: HttpCallConfig,
  kind: AuthKind,
  signal: AbortSignal
): RequestInit {
  const token = getToken(kind)
  const headers: Record<string, string> = { ...(cfg.headers ?? {}) }
  if (token) headers.Authorization = 'Bearer ' + token

  let body: BodyInit | undefined
  if (data instanceof FormData) {
    delete headers['Content-Type']
    delete headers['content-type']
    body = data
  } else if (data !== undefined && data !== null && method !== 'GET') {
    if (!headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json'
    }
    body = typeof data === 'string' ? data : JSON.stringify(data)
  }

  return { method, headers, body, credentials: 'same-origin', signal }
}

function handleTransportError(err: unknown, timedOut: boolean, timeoutMs: number, silent?: boolean): never {
  const message = err instanceof Error ? err.message : ''
  const isTimeout = timedOut || message.includes('timeout')
  const action = httpFailureAction({ business: false, timeout: isTimeout, silent })
  if (action.type === 'notify') toast.error(globalThis.navigator?.onLine === false ? '当前网络已断开，请检查网络连接' : action.message)
  if (isTimeout) throw new Error(`timeout of ${timeoutMs}ms exceeded`)
  throw err instanceof Error ? err : new Error(String(err))
}

const retryable = new Set([
  '/client/catalog/home', '/client/catalog/departments', '/client/catalog/doctors',
  '/client/catalog/doctors/{id}/schedules', '/client/appointment/page', '/client/record/page',
  '/admin/appointment/page', '/admin/schedule/page', '/admin/record/page'
])

function backoff(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const abort = () => { clearTimeout(timer); reject(new DOMException('已取消', 'AbortError')) }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, 400)
    signal.addEventListener('abort', abort, { once: true })
  })
}

async function fetchText(url: string, init: RequestInit, signal: AbortSignal, retry: boolean) {
  const once = async () => {
    signal.throwIfAborted()
    const res = await fetch(url, init)
    return { status: res.status, ok: res.ok, text: res.status === 204 ? '' : await res.text() }
  }
  try {
    const result = await once()
    if (!retry || ![502, 503, 504].includes(result.status) || readEnvelope(result.text)) return result
  } catch (err) {
    if (!retry || signal.aborted || !(err instanceof TypeError)) throw err
  }
  await backoff(signal)
  return once()
}

async function fetchWithTimeout(url: string, options: HttpCallConfig, kind: AuthKind, retry: boolean,
  makeInit: (signal: AbortSignal) => RequestInit) {
  const token = getToken(kind)
  const controller = new AbortController()
  const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal
  const timeoutMs = options.timeout ?? DEFAULT_TIMEOUT_MS
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const result = await fetchText(url, makeInit(signal), signal, retry)
    signal.throwIfAborted()
    if (token !== getToken(kind)) throw new DOMException('身份已变更', 'AbortError')
    return result
  } catch (err) {
    if (options.signal?.aborted || token !== getToken(kind)) throw new DOMException('已取消', 'AbortError')
    return handleTransportError(err, controller.signal.aborted, timeoutMs, options.silent)
  } finally {
    clearTimeout(timer)
  }
}

function statusText(status: number): string {
  if (status === 413) return '上传的文件过大，请压缩后重试（单张不超过 5MB）'
  if (status === 429) return '操作过于频繁，请稍后再试'
  return [502, 503, 504].includes(status) ? '服务暂时不可用，请稍后重试' : '连接失败，请稍后重试'
}

function readEnvelope(text: string): { code: number; msg?: string; data?: unknown } | undefined {
  let payload: { code?: unknown; msg?: unknown; data?: unknown } | null
  try {
    payload = JSON.parse(text) as typeof payload
  } catch {
    return undefined
  }
  if (typeof payload?.code !== 'number' || !Number.isFinite(payload.code)) return undefined
  return {
    code: payload.code,
    msg: typeof payload.msg === 'string' ? payload.msg : undefined,
    data: payload.data
  }
}

function rejectBusinessError(code: number, msg: string | undefined, kind: AuthKind, silent?: boolean): never {
  const action = httpFailureAction({ business: true, code, msg, silent })
  if (action.type === 'reauth') {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('yuzhua:expired', { detail: kind }))
    if (currentDemo()) {
      endDemo()
      throw new Error('体验已结束，请重新选择角色')
    }
    clearToken(kind)
    localStorage.removeItem('yuzhua_' + kind + '_user')
    const target = kind === 'admin' ? '/admin/login' : '/login'
    if (location.pathname !== target) {
      location.replace(`${target}?redirect=${encodeURIComponent(location.pathname + location.search)}`)
    }
  } else if (action.type === 'notify') {
    toast.error(action.message)
  }
  const err = new Error(msg || '业务失败') as BusinessError
  err.code = code
  throw err
}

async function sendRequest<T>(
  method: Uppercase<HttpMethod>,
  urlTemplate: string,
  options: {
    path?: unknown
    params?: unknown
    data?: unknown
  } & HttpCallConfig = {}
): Promise<T> {
  const kind = resolveKind(urlTemplate, options)
  const token = getToken(kind)
  const fullUrl = buildUrl(urlTemplate, options.path, options.params)
  const response = await fetchWithTimeout(fullUrl, options, kind,
    method === 'GET' && retryable.has(urlTemplate),
    (signal) => buildRequestInit(method, options.data, options, kind, signal))
  if (token !== getToken(kind)) throw new DOMException('身份已变更', 'AbortError')
  if (response.status === 204) return undefined as T

  const payload = readEnvelope(response.text)
  if (payload) {
    if (response.ok && payload.code === 200) return payload.data as T
    return rejectBusinessError(payload.code, payload.msg, kind, options.silent)
  }

  const message = response.ok ? '服务器响应格式有误，请稍后重试' : statusText(response.status)
  if (!options.silent) toast.error(message)
  throw Object.assign(new Error(message), { code: response.status })
}

export function request<P extends PathsWithMethod<M>, M extends HttpMethod>(
  method: M,
  path: P,
  options?: RequestOptions<P, M>
): Promise<ResponseData<P, M>> {
  const upper = method.toUpperCase() as Uppercase<HttpMethod>
  return sendRequest<ResponseData<P, M>>(upper, String(path), options)
}

export function get<P extends PathsWithMethod<'get'>>(
  path: P,
  params?: QueryParams<P, 'get'>,
  cfg?: Omit<RequestOptions<P, 'get'>, 'params' | 'data'>
): Promise<ResponseData<P, 'get'>> {
  return request('get', path, { ...cfg, params: params ?? undefined })
}

export function post<P extends PathsWithMethod<'post'>>(
  path: P,
  data?: RequestBody<P, 'post'>,
  cfg?: Omit<RequestOptions<P, 'post'>, 'data'>
): Promise<ResponseData<P, 'post'>> {
  return request('post', path, { ...cfg, data })
}

export function put<P extends PathsWithMethod<'put'>>(
  path: P,
  data?: RequestBody<P, 'put'>,
  cfg?: Omit<RequestOptions<P, 'put'>, 'data'>
): Promise<ResponseData<P, 'put'>> {
  return request('put', path, { ...cfg, data })
}

export function patch<P extends PathsWithMethod<'patch'>>(
  path: P,
  data: RequestBody<P, 'patch'>,
  cfg?: Omit<RequestOptions<P, 'patch'>, 'data'>
): Promise<ResponseData<P, 'patch'>> {
  return request('patch', path, { ...cfg, data })
}

export function del<P extends PathsWithMethod<'delete'>>(
  path: P,
  cfg?: Omit<RequestOptions<P, 'delete'>, 'data'>
): Promise<ResponseData<P, 'delete'>> {
  return request('delete', path, cfg as RequestOptions<P, 'delete'>)
}

export function upload(file: File, kind: AuthKind = 'client'): Promise<Schema<'UploadVo'>> {
  const fd = new FormData()
  fd.append('file', file)
  return sendRequest<Schema<'UploadVo'>>('POST', '/common/upload', { data: fd, kind })
}
