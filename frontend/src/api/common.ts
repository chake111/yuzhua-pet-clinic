import { post, upload } from './http.ts'
import type { AuthKind, PathParams, Schema } from './types.ts'
import { getToken } from '../utils/token.ts'
import { imageError } from '../utils/imagePreprocess.ts'

export function demoLogin(role: PathParams<'/common/demo/{role}/login', 'post'>['role']) {
  return post('/common/demo/{role}/login', undefined, { path: { role }, silent: true })
}

export type Purpose = 'BOOKING' | 'CONSULT' | 'MESSAGE' | 'PET' | 'PROFILE' | 'DOCTOR' | 'NOTICE' | 'REVIEW' | 'RECORD'

async function checksum(file: File) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function uploadFile(file: File, kind: AuthKind = 'client', purpose: Purpose = 'BOOKING',
                                 clinicId?: number | null): Promise<Schema<'UploadVo'>> {
  const error = imageError(file)
  if (error || !file.size) throw new Error(error || '图片为空')
  const identity = getToken(kind)
  const check = () => {
    if (getToken(kind) !== identity) throw new DOMException('身份已变更', 'AbortError')
  }
  const sha256 = await checksum(file)
  check()
  const body = { purpose, clinicId: clinicId ?? undefined, size: file.size, contentType: file.type, sha256 }
  const ticket = await post('/common/upload/presign', body, { kind, silent: true }).catch((err: unknown) => {
    if (err instanceof Error && 'code' in err && err.code === 501) return null
    throw err
  })
  check()
  if (ticket === null) return upload(file, kind)
  if (!ticket || !/^\/storage\/tmp\/\d+\/[a-f0-9]{32}\?/.test(ticket.url)) throw new Error('上传链接无效')
  const result = await fetch(ticket.url, {
    method: 'PUT', body: file, credentials: 'omit', redirect: 'error',
    referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(60_000)
  })
  check()
  const etag = result.headers.get('etag')?.replaceAll('"', '')
  if (!result.ok || !etag) throw new Error('上传中断，请重试')
  return post('/common/upload/confirm', { id: ticket.id, etag }, { kind })
}
