export interface NoticeDraftForm {
  title?: string
  cover?: string
  summary?: string
  content?: string
  type?: number
  topFlag?: number
  status?: number
  viewCount?: unknown
  publishTime?: unknown
  publishBy?: unknown
  createTime?: unknown
  updateTime?: unknown
}

export function validateNoticeDraft(form: NoticeDraftForm): string | null {
  if (!form.title?.trim()) return '请填写标题'
  // 原因: 草稿允许空正文，仅发布态要求正文以对齐 NoticeService.validate
  if (form.status === 1 && !form.content?.trim()) return '请填写正文'
  return null
}

export function buildNoticePayload(form: NoticeDraftForm): Omit<
  NoticeDraftForm,
  'viewCount' | 'publishTime' | 'publishBy' | 'createTime' | 'updateTime'
> {
  const { viewCount: _v, publishTime: _pt, publishBy: _pb, createTime: _ct, updateTime: _ut, ...rest } = form
  return {
    ...rest,
    title: (form.title ?? '').trim()
  }
}
