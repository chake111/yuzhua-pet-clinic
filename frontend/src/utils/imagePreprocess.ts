export function imageError(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) return '请选择 JPG、PNG、WebP 或 GIF 文件'
  if (file.size > 5 * 1024 * 1024) return '图片不能超过 5 MB'
  return ''
}

export async function prepareImage(file: File) {
  const error = imageError(file)
  if (error) throw new Error(error)
  if (file.type === 'image/gif' || !globalThis.createImageBitmap) return file
  const bitmap = await createImageBitmap(file)
  try {
    const ratio = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height))
    if (ratio === 1 && file.size <= 1.5 * 1024 * 1024) return file
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.85))
    if (!blob || blob.size >= file.size) return file
    const ext = blob.type === 'image/webp' ? '.webp' : '.png'
    return new File([blob], file.name.replace(/\.[^.]*$/, '') + ext, { type: blob.type })
  } finally {
    bitmap.close()
  }
}
