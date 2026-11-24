import { upload } from './http.js'

export interface UploadResult {
  url: string
}

export function uploadFile(file: File, kind: 'client' | 'admin' = 'client'): Promise<UploadResult> {
  return upload(file, kind)
}
