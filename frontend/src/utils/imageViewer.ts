import { reactive } from 'vue'

export type ImageViewerOwner = string | symbol | null

export interface ImageViewerState {
  errorHint: string
  suspended: boolean
  open: boolean
  urls: string[]
  captions: string[]
  title: string
  owner: ImageViewerOwner
  index: number
}

export interface OpenImageViewerOptions {
  errorHint?: string
  captions?: readonly string[]
  title?: string
  owner?: ImageViewerOwner
}

const viewer = reactive<ImageViewerState>({
  errorHint: '',
  suspended: false,
  open: false,
  urls: [],
  captions: [],
  title: '',
  owner: null,
  index: 0
})

let triggerEl: HTMLElement | null = null

const toList = (v: string | readonly string[] | null | undefined): string[] =>
  (Array.isArray(v) ? v : String(v || '').split(','))
    .map((s) => String(s || '').trim())
    .filter(Boolean)

export function openImageViewer(
  urls: string | readonly string[] | null | undefined,
  index = 0,
  { captions = [], title = '', owner = null, errorHint = '' }: OpenImageViewerOptions = {}
): void {
  const list = toList(urls)
  if (!list.length) return
  triggerEl = typeof document !== 'undefined' && typeof HTMLElement !== 'undefined' && document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null
  viewer.errorHint = errorHint
  viewer.suspended = false
  viewer.urls = list
  viewer.captions = captions.length === list.length ? captions.map((c) => c || '') : list.map(() => '')
  viewer.title = title
  viewer.owner = owner
  viewer.index = Math.min(Math.max(Number(index) || 0, 0), list.length - 1)
  viewer.open = true
}

export function closeImageViewer(): void {
  viewer.open = false
  viewer.urls = []
  viewer.captions = []
  viewer.title = ''
  viewer.errorHint = ''
  viewer.suspended = false
  viewer.owner = null
  viewer.index = 0
  const el = triggerEl
  triggerEl = null
  if (el && el.isConnected) el.focus({ preventScroll: true })
}

export function closeImageViewerFor(owner: ImageViewerOwner): void {
  if (viewer.owner === owner) closeImageViewer()
}

// 原因: el-image-viewer 仅在挂载时读取 initial-index，此处回写索引不会反向触发重渲染
export function onViewerSwitch(index: number): void {
  viewer.index = Number(index) || 0
}

export const imageViewer = viewer
