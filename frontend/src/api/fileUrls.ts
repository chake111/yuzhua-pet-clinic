import { shallowReactive } from 'vue'
import { getToken } from '../utils/token.ts'

declare module 'vue' {
  interface ComponentCustomProperties {
    $imageUrl: typeof imageUrl
  }
}

const files = shallowReactive(new Map<string, string>())
const pending = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs='
let generation = 0
let identity = ''

export function clearFileUrls() {
  generation++
  for (const url of files.values()) if (url.startsWith('blob:')) URL.revokeObjectURL(url)
  files.clear()
}

async function resolve(ref: string, id: string, stamp: number) {
  const kind = location.pathname.startsWith('/admin') ? 'admin' : 'client'
  const token = getToken(kind)
  const same = () => stamp === generation && token === getToken(kind)
  try {
    const { loadPrivateImage } = await import('./privateImage.ts')
    const blob = await loadPrivateImage(id, kind, same)
    if (blob && same()) files.set(ref, URL.createObjectURL(blob))
  } catch {
    if (same()) files.set(ref, 'data:,')
  }
}

export function imageUrl(ref?: string | null): string {
  if (!ref) return ''
  const match = /^\/api\/common\/files\/([a-f0-9]{32})\/access$/.exec(ref)
  if (!match?.[1]) return ref
  const token = getToken(location.pathname.startsWith('/admin') ? 'admin' : 'client')
  if (identity !== token) {
    clearFileUrls()
    identity = token
  }
  if (!files.has(ref)) {
    files.set(ref, pending)
    void resolve(ref, match[1], generation)
  }
  return files.get(ref) ?? pending
}
