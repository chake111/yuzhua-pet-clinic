import { get } from './http.ts'
import type { AuthKind } from './types.ts'

export async function loadPrivateImage(id: string, kind: AuthKind, current: () => boolean) {
  if (!current()) return
  const access = await get('/common/files/{id}/access', undefined, { path: { id }, kind, silent: true })
  if (!current()) return
  if (!access || !/^\/storage\/protected\/\d+\/[a-f0-9]{32}\?/.test(access.url)) throw new Error('图片链接无效')
  const response = await fetch(access.url, {
    credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
    signal: AbortSignal.timeout(20_000)
  })
  if (!response.ok) throw new Error('图片加载失败')
  return response.blob()
}
