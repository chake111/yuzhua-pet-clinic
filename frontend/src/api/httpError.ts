interface HttpFailureInput {
  business?: boolean
  code?: number
  msg?: string
  timeout?: boolean
  silent?: boolean
}

type HttpFailureAction =
  | { readonly type: 'reauth' }
  | { readonly type: 'silent' }
  | { readonly type: 'notify'; readonly message: string }

export function httpFailureAction({
  business,
  code,
  msg,
  timeout = false,
  silent = false
}: HttpFailureInput): HttpFailureAction {
  if (business && code === 401) {
    return { type: 'reauth' }
  }
  if (silent) {
    return { type: 'silent' }
  }
  if (business) {
    return { type: 'notify', message: msg || '操作未成功' }
  }
  return { type: 'notify', message: timeout ? '请求超时，请稍后重试' : '连接失败，请稍后重试' }
}
