export function targetOrigin(raw, skipHeaders = false) {
  const url = new URL(raw)
  const local = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !(local && ['http:', 'https:'].includes(url.protocol) || url.origin === 'https://yuzhua-petclinic.top')) {
    throw Error('仅允许本地回环地址或指定生产站点')
  }
  if (!local && skipHeaders) throw Error('生产验收必须校验缓存与压缩')
  return url.origin
}

export function requestDecision({ origin, role, login, review }, method, raw) {
  const url = new URL(raw)
  if (url.origin !== origin) return 'block'
  if (['GET', 'HEAD'].includes(method)) return 'read'
  const path = role === 'user' ? '/api/client/auth/login' : '/api/admin/auth/login'
  if (method === 'POST' && !url.search) {
    if (login && url.pathname === path) return 'login'
    if (review && role === 'user' && url.pathname === '/api/client/review') return 'simulate'
  }
  return 'block'
}

export function validateDoctors(doctors) {
  if (!Array.isArray(doctors) || doctors.some((d, i) =>
    !(d.bookableRemain > 0) || d.consultationFee == null || !Number.isFinite(Number(d.consultationFee)) ||
    (i && Number(d.consultationFee) < Number(doctors[i - 1].consultationFee)))) {
    throw Error('医生列表号源或费用排序异常')
  }
  return doctors
}

export async function httpChecks(origin, skipHeaders) {
  const get = async path => {
    const res = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(15000),
      headers: { 'Accept-Encoding': 'gzip' } })
    if (path === '/demo' && [301, 302, 307, 308].includes(res.status) &&
        new URL(res.headers.get('location'), origin).href === origin + '/demo/') return get('/demo/')
    if (res.status !== 200) throw Error('HTTP ' + res.status + ' ' + path.split('?')[0])
    return res
  }
  const home = get('/')
  let doctors
  const checks = [
    ...['/api/actuator/health', '/api/actuator/health/readiness'].map(path =>
      [path, async () => (await (await get(path)).json()).status === 'UP']),
    ['/healthz', async () => (await (await get('/healthz')).text()).length > 0],
    ['/', async () => skipHeaders || (await home).headers.get('content-encoding') === 'gzip' &&
      /no-cache/i.test((await home).headers.get('cache-control'))],
    ['entry', async () => {
      const html = await (await home).text()
      const path = html.match(/<script\b[^>]*\bsrc=["'](\/assets\/index-[\w-]+\.js)["']/i)?.[1]
      if (!path) return false
      const res = await get(path)
      await res.body.cancel()
      return skipHeaders || res.headers.get('content-encoding') === 'gzip' && /immutable/i.test(res.headers.get('cache-control'))
    }],
    ['/demo-preload.json', async () => Boolean(await (await get('/demo-preload.json')).json())],
    ['/demo', async () => (await (await get('/demo')).text()).includes('demo=doctor')],
    ['catalog', async () => (await (await get('/api/client/catalog/home')).json()).code === 200],
    ['doctors', async () => {
      const response = await get('/api/client/catalog/doctors?hasSlots=true&sort=fee_asc&pageNum=1&pageSize=10')
      const body = await response.json()
      if (body.code !== 200) return false
      doctors = validateDoctors(body.data.records)
      return true
    }]
  ]
  const results = await Promise.all(checks.map(async ([name, check]) => {
    try {
      if (await check()) return { name, status: name === 'doctors' && !doctors.length ? 'SKIPPED_NO_FIXTURE' : 'PASS' }
    } catch { /* 只在报告中保留检查名，避免泄漏响应内容 */ }
    return { name, status: 'FAIL' }
  }))
  return { results, doctors }
}
