export type PreviewOwner = string | symbol | null

export interface ImagePreviewPayload {
  urls: string[]
  index: number
  options: {
    captions: string[]
    title: string
    owner: PreviewOwner
  }
}

export function normalizeGalleryImages(input: string | readonly string[] | null | undefined): string[] {
  const raw = Array.isArray(input) ? input : String(input || '').split(',')
  return raw.map((item) => String(item || '').trim()).filter(Boolean)
}

export function buildPreviewPayload(
  urls: readonly string[],
  index: number,
  owner: PreviewOwner,
  title = '',
  captions: readonly string[] = []
): ImagePreviewPayload {
  return {
    urls: [...urls],
    index,
    options: {
      captions: [...captions],
      title,
      owner
    }
  }
}
