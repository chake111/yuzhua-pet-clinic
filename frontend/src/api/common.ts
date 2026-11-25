import { upload } from './http'
import type { AuthKind, Schema } from './types'

export function uploadFile(file: File, kind: AuthKind = 'client'): Promise<Schema<'UploadVo'>> {
  return upload(file, kind)
}
