import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { del, get, patch, post, put, request, upload } from '../src/api/http.ts'
import {
  hideConsultMessage, moderateConsult, noticeStatus, recheckRefund, recordFollowUp, refundEntries,
  reviewStatus, toggleDepartment, toggleDoctor, userStatus, visitFollowUps
} from '../src/api/admin.ts'
import { chooseArea, clinicId, listClinics, listServices } from '../src/composables/nearby.ts'

const originalFetchDesc = Object.getOwnPropertyDescriptor(globalThis, 'fetch')
const originalStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
const originalLocationDesc = Object.getOwnPropertyDescriptor(globalThis, 'location')
const originalDocumentDesc = Object.getOwnPropertyDescriptor(globalThis, 'document')

let storageMap = new Map()
let replaceCalls = []
let fetchCalls = []
let currentFetchImpl = async () => new Response(JSON.stringify({ code: 200, data: null }), { status: 200 })

function restoreGlobal(name, desc) {
  if (desc) {
    Object.defineProperty(globalThis, name, desc)
  } else {
    delete globalThis[name]
  }
}

function installStorageAndLocation(pathname = '/appointments', search = '?tab=all') {
  storageMap = new Map()
  replaceCalls = []
  globalThis.localStorage = {
    getItem: (key) => (storageMap.has(key) ? storageMap.get(key) : null),
    setItem: (key, value) => { storageMap.set(key, String(value)) },
    removeItem: (key) => { storageMap.delete(key) }
  }
  globalThis.location = {
    pathname,
    search,
    replace: (url) => { replaceCalls.push(url) }
  }
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (payload === null ? '' : JSON.stringify(payload))
  }
}

beforeEach(() => {
  fetchCalls = []
  currentFetchImpl = async () => jsonResponse({ code: 200, data: 'ok' })
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url, init })
    return currentFetchImpl(url, init)
  }
  installStorageAndLocation()
  restoreGlobal('document', originalDocumentDesc)
})

after(() => {
  restoreGlobal('fetch', originalFetchDesc)
  restoreGlobal('localStorage', originalStorageDesc)
  restoreGlobal('location', originalLocationDesc)
  restoreGlobal('document', originalDocumentDesc)
})

test('路径参数进行 URI 编码并忽略 null/undefined 占位符', async () => {
  const data = await request('get', '/client/appointments/{id}', {
    path: { id: 'a/b?c=1&d= 2', extra: null, skipped: undefined }
  })
  assert.equal(data, 'ok')
  assert.equal(fetchCalls[0].url, '/api/client/appointments/a%2Fb%3Fc%3D1%26d%3D%202')
  assert.equal(fetchCalls[0].init.method, 'GET')
  assert.equal(fetchCalls[0].init.credentials, 'same-origin')

  for (const id of [null, undefined]) {
    await request('get', '/client/appointments/{id}', { path: { id } })
    assert.equal(fetchCalls.at(-1).url, '/api/client/appointments/{id}')
  }
})

test('停诊交接与按原退款号核账使用对应订单，保留历史筛选和联系结果', async () => {
  const contact = { cancel: false, note: '已联系，等待改约' }
  await visitFollowUps({ doctorId: 5, history: false })
  await recordFollowUp(27, contact)
  await refundEntries({ history: true, pageNum: 2 })
  await recheckRefund(27, 'RP3908')
  assert.deepEqual(fetchCalls.map(({ url, init }) => [init.method, url]), [
    ['GET', '/api/admin/appointment/follow-ups?doctorId=5&history=false'],
    ['POST', '/api/admin/appointment/27/follow-up'],
    ['GET', '/api/admin/appointment/refunds?history=true&pageNum=2'],
    ['POST', '/api/admin/appointment/27/refunds/RP3908/recheck']
  ])
  assert.deepEqual(JSON.parse(fetchCalls[1].init.body), contact)
  assert.equal(fetchCalls[3].init.body, undefined)
})

test('院区刷新合并并发查询，已停用的手选院区不会沿用到服务筛选', async () => {
  chooseArea('城东', 2)
  const rows = [{ id: 2, status: 0 }]
  currentFetchImpl = async () => jsonResponse({ code: 200, data: rows })
  const request = listClinics()
  assert.equal(listClinics(), request)
  assert.deepEqual(await request, rows)
  assert.equal(clinicId.value, undefined)
  currentFetchImpl = async () => jsonResponse({ code: 200, data: [{ id: 1, name: '内科' }] })
  assert.deepEqual(await listServices(), [{ id: 1, name: '内科' }])
  assert.deepEqual(fetchCalls.map(c => c.url), ['/api/client/catalog/clinics', '/api/client/catalog/services'])
})

test('PATCH 将状态写入 JSON 请求体', async () => {
  await patch('/admin/doctor/{id}/status', { status: 0 }, { path: { id: 42 } })

  assert.equal(fetchCalls[0].url, '/api/admin/doctor/42/status')
  assert.equal(fetchCalls[0].init.method, 'PATCH')
  assert.equal(fetchCalls[0].init.headers['Content-Type'], 'application/json')
  assert.equal(fetchCalls[0].init.body, '{"status":0}')
})

test('管理端状态和处置接口将字段放入 PATCH 请求体', async () => {
  const cases = [
    [() => toggleDoctor(1, 0), '/admin/doctor/1/status', { status: 0 }],
    [() => toggleDepartment(2, 1), '/admin/department/2/status', { status: 1 }],
    [() => reviewStatus(3, 0), '/admin/review/3/status', { status: 0 }],
    [() => noticeStatus(4, 2), '/admin/notice/4/status', { status: 2 }],
    [() => userStatus(5, 1), '/admin/user/5/status', { status: 1 }],
    [() => hideConsultMessage(6, 0), '/admin/consult/message/6/hidden', { hidden: 0 }],
    [() => moderateConsult(7, 2, '违规'), '/admin/consult/7/moderate', { moderateStatus: 2, reason: '违规' }]
  ]
  for (const [send, path, body] of cases) {
    await send()
    const call = fetchCalls.at(-1)
    assert.equal(call.url, '/api' + path)
    assert.equal(call.init.method, 'PATCH')
    assert.deepEqual(JSON.parse(call.init.body), body)
  }
})

test('查询参数序列化数组与原始值，忽略 null/undefined，并兼容已有 ? 分隔符', async () => {
  await get('/client/doctors', {
    deptId: 12,
    active: true,
    keyword: '猫',
    tags: ['内科', '外科', null, undefined],
    ignored: null,
    ignoredUndef: undefined,
    nested: { a: 1 }
  })
  assert.equal(
    fetchCalls[0].url,
    '/api/client/doctors?deptId=12&active=true&keyword=%E7%8C%AB&tags=%E5%86%85%E7%A7%91&tags=%E5%A4%96%E7%A7%91'
  )
  assert.equal(fetchCalls[0].init.method, 'GET')

  await request('get', '/client/doctors?fixed=1', { params: { page: 2 } })
  assert.equal(fetchCalls[1].url, '/api/client/doctors?fixed=1&page=2')

  await get('/client/doctors', { empty: null })
  assert.equal(fetchCalls[2].url, '/api/client/doctors')
})

test('按 /admin 前缀与 cfg.kind 选择令牌作用域，无令牌时不附带 Authorization', async () => {
  storageMap.set('yuzhua_client_token', 'client-tok')
  storageMap.set('yuzhua_admin_token', 'admin-tok')

  await get('/client/home')
  assert.equal(fetchCalls[0].init.headers.Authorization, 'Bearer client-tok')

  await get('/admin/dashboard')
  assert.equal(fetchCalls[1].init.headers.Authorization, 'Bearer admin-tok')

  await post('/common/upload', undefined, { kind: 'admin' })
  assert.equal(fetchCalls[2].init.headers.Authorization, 'Bearer admin-tok')
  assert.equal(fetchCalls[2].init.body, undefined)
  assert.equal('Content-Type' in fetchCalls[2].init.headers, false)

  await get('/admin/profile', undefined, { kind: 'client' })
  assert.equal(fetchCalls[3].init.headers.Authorization, 'Bearer client-tok')

  storageMap.clear()
  await get('/client/home')
  assert.equal('Authorization' in fetchCalls[4].init.headers, false)
})

test('FormData 主动删除大小写 Content-Type，JSON/字符串/GET 请求体与 Idempotency-Key 行为正确', async () => {
  const fd = new FormData()
  fd.append('file', new Blob(['abc'], { type: 'text/plain' }), 'a.txt')

  await post('/common/upload', fd, {
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'idem-upper' }
  })
  assert.equal('Content-Type' in fetchCalls[0].init.headers, false)
  assert.equal(fetchCalls[0].init.headers['Idempotency-Key'], 'idem-upper')
  assert.equal(fetchCalls[0].init.body, fd)
  assert.equal(fetchCalls[0].init.method, 'POST')

  await put('/admin/notices/{id}', fd, {
    path: { id: 7 },
    headers: { 'content-type': 'application/json', 'Idempotency-Key': 'idem-lower' }
  })
  assert.equal('content-type' in fetchCalls[1].init.headers, false)
  assert.equal(fetchCalls[1].init.headers['Idempotency-Key'], 'idem-lower')
  assert.equal(fetchCalls[1].init.body, fd)
  assert.equal(fetchCalls[1].init.method, 'PUT')

  await post('/client/appointments', { scheduleId: 10 }, {
    headers: { 'Idempotency-Key': 'idem-json' }
  })
  assert.equal(fetchCalls[2].init.headers['Content-Type'], 'application/json')
  assert.equal(fetchCalls[2].init.headers['Idempotency-Key'], 'idem-json')
  assert.equal(fetchCalls[2].init.body, JSON.stringify({ scheduleId: 10 }))

  await post('/client/appointments', '{"raw":1}', {
    headers: { 'content-type': 'text/plain' }
  })
  assert.equal(fetchCalls[3].init.headers['content-type'], 'text/plain')
  assert.equal('Content-Type' in fetchCalls[3].init.headers, false)
  assert.equal(fetchCalls[3].init.body, '{"raw":1}')

  await request('get', '/client/home', { data: { ignored: true } })
  assert.equal(fetchCalls[4].init.body, undefined)
  assert.equal('Content-Type' in fetchCalls[4].init.headers, false)

  await del('/admin/notices/{id}', { path: { id: 5 } })
  assert.equal(fetchCalls[5].url, '/api/admin/notices/5')
  assert.equal(fetchCalls[5].init.method, 'DELETE')

  const file = new File(['png'], 'pet.png', { type: 'image/png' })
  await upload(file, 'admin')
  assert.equal(fetchCalls[6].url, '/api/common/upload')
  assert.equal(fetchCalls[6].init.method, 'POST')
  assert.ok(fetchCalls[6].init.body instanceof FormData)
  assert.equal(fetchCalls[6].init.body.get('file'), file)

  await post('/client/appointments', null)
  assert.equal(fetchCalls.at(-1).init.body, undefined)
  assert.equal('Content-Type' in fetchCalls.at(-1).init.headers, false)

  await post('/client/appointments', '{"raw":2}', { headers: { 'Content-Type': 'text/plain' } })
  assert.equal(fetchCalls.at(-1).init.headers['Content-Type'], 'text/plain')
})

test('真实 AbortController 超时中止请求并在完成或失败时清理定时器', async () => {
  const realSetTimeout = globalThis.setTimeout
  const realClearTimeout = globalThis.clearTimeout
  const cleared = []
  let toastText = ''

  globalThis.clearTimeout = (id) => {
    cleared.push(id)
    return realClearTimeout(id)
  }
  globalThis.setTimeout = (fn, ms, ...args) => {
    const handle = realSetTimeout(fn, ms, ...args)
    if (ms === 3000 || ms === 4500) handle.unref?.()
    return handle
  }
  globalThis.document = {
    body: { appendChild: () => {} },
    createElement: () => {
      const el = {
        className: '',
        style: {},
        setAttribute: () => {},
        remove: () => {},
        appendChild: (child) => { if (child.textContent) toastText = child.textContent },
        set textContent(v) { this._text = v },
        get textContent() { return this._text }
      }
      return el
    }
  }

  try {
    currentFetchImpl = (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        reject(new Error('aborted'))
      })
    })

    await assert.rejects(
      () => get('/client/home', undefined, { timeout: 15 }),
      /timeout of 15ms exceeded/
    )
    assert.equal(fetchCalls[0].init.signal.aborted, true)
    assert.equal(cleared.length >= 1, true)
    assert.equal(toastText, '请求超时，请稍后重试')

    toastText = ''
    currentFetchImpl = async () => jsonResponse({ code: 200, data: { ok: true } })
    const res = await get('/client/home', undefined, { timeout: 5000 })
    assert.deepEqual(res, { ok: true })
    assert.equal(cleared.length >= 2, true)
    assert.equal(toastText, '')

    const connectionError = new Error('socket closed')
    currentFetchImpl = async () => { throw connectionError }
    await assert.rejects(() => get('/client/home'), (err) => err === connectionError)
    assert.equal(toastText, '连接失败，请稍后重试')
    assert.equal(fetchCalls.at(-1).init.signal.aborted, false)

    toastText = ''
    currentFetchImpl = () => Promise.reject('connection reset')
    await assert.rejects(
      () => get('/client/home', undefined, { silent: true }),
      (err) => err instanceof Error && err.message === 'connection reset'
    )
    assert.equal(toastText, '')

    globalThis.document = { ...globalThis.document }
    currentFetchImpl = async () => { throw new Error('network timeout') }
    await assert.rejects(() => get('/client/home'), /timeout of 20000ms exceeded/)
    assert.equal(toastText, '请求超时，请稍后重试')
  } finally {
    globalThis.setTimeout = realSetTimeout
    globalThis.clearTimeout = realClearTimeout
  }
})

test('401 业务码清理对应端令牌并跳转登录（silent=true 仍强制重登，已在登录页不重复跳转）', async () => {
  storageMap.set('yuzhua_client_token', 'client-tok')
  storageMap.set('yuzhua_admin_token', 'admin-tok')
  currentFetchImpl = async () => jsonResponse({ code: 401, msg: '未登录' })

  await assert.rejects(
    () => get('/client/profile', undefined, { silent: true }),
    (err) => err.message === '未登录' && err.code === 401
  )
  assert.equal(storageMap.has('yuzhua_client_token'), false)
  assert.equal(storageMap.get('yuzhua_admin_token'), 'admin-tok')
  assert.deepEqual(replaceCalls, ['/login?redirect=%2Fappointments%3Ftab%3Dall'])

  installStorageAndLocation('/admin/orders', '')
  storageMap.set('yuzhua_client_token', 'client-tok')
  storageMap.set('yuzhua_admin_token', 'admin-tok')
  await assert.rejects(
    () => get('/admin/orders'),
    (err) => err.code === 401
  )
  assert.equal(storageMap.has('yuzhua_admin_token'), false)
  assert.equal(storageMap.get('yuzhua_client_token'), 'client-tok')
  assert.deepEqual(replaceCalls, ['/admin/login?redirect=%2Fadmin%2Forders'])

  installStorageAndLocation('/login', '')
  storageMap.set('yuzhua_client_token', 'client-tok')
  await assert.rejects(() => get('/client/profile'), (err) => err.code === 401)
  assert.equal(storageMap.has('yuzhua_client_token'), false)
  assert.deepEqual(replaceCalls, [])
})

test('处理 HTTP 非 2xx、非 200 业务码、空响应体与非信封载荷解包', async () => {
  const realSetTimeout = globalThis.setTimeout
  let toastText = ''
  globalThis.setTimeout = (fn, ms, ...args) => {
    const handle = realSetTimeout(fn, ms, ...args)
    if (ms === 3000 || ms === 4500) handle.unref?.()
    return handle
  }
  globalThis.document = {
    body: { appendChild: () => {} },
    createElement: () => ({
      className: '',
      style: {},
      setAttribute: () => {},
      remove: () => {},
      appendChild: (child) => { if (child.textContent) toastText = child.textContent },
      set textContent(v) { this._text = v },
      get textContent() { return this._text }
    })
  }

  try {
    currentFetchImpl = async () => jsonResponse({ code: 503, msg: '存储空间不足' }, 503)
    await assert.rejects(() => get('/client/home'), (err) => err.code === 503 && err.message === '存储空间不足')
    assert.equal(toastText, '存储空间不足')

    currentFetchImpl = async () => jsonResponse({ code: 200, msg: 'HTTP 响应未成功' }, 502)
    await assert.rejects(() => get('/client/home'), (err) => err.code === 200 && err.message === 'HTTP 响应未成功')

    currentFetchImpl = async () => jsonResponse({ code: 502, msg: 123 }, 502)
    await assert.rejects(
      () => get('/client/home', undefined, { silent: true }),
      (err) => err.code === 502 && err.message === '业务失败'
    )

    toastText = ''
    currentFetchImpl = async () => new Response('<html>gateway error</html>', { status: 502 })
    await assert.rejects(() => get('/client/home'), (err) => err.code === 502)
    assert.equal(toastText, '服务暂时不可用，请稍后重试')
    toastText = ''
    await assert.rejects(
      () => get('/client/home', undefined, { silent: true }),
      (err) => err.code === 502 && err.message === '服务暂时不可用，请稍后重试'
    )
    assert.equal(toastText, '')

    toastText = ''
    currentFetchImpl = async () => jsonResponse({ code: 400, msg: '时段已满' })
    await assert.rejects(
      () => post('/client/appointments', { scheduleId: 1 }),
      (err) => err.message === '时段已满' && err.code === 400
    )
    assert.equal(toastText, '时段已满')

    toastText = ''
    currentFetchImpl = async () => jsonResponse({ code: 500 })
    await assert.rejects(
      () => post('/client/appointments', { scheduleId: 1 }, { silent: true }),
      (err) => err.message === '业务失败' && err.code === 500
    )
    assert.equal(toastText, '')

    currentFetchImpl = async () => new Response(null, { status: 204 })
    assert.equal(await get('/client/home'), undefined)

    currentFetchImpl = async () => jsonResponse({ code: 200, data: null })
    assert.equal(await get('/client/home'), null)

    currentFetchImpl = async () => new Response(null, { status: 200 })
    await assert.rejects(() => get('/client/home', undefined, { silent: true }), /响应格式/)

    currentFetchImpl = async () => new Response('null', { status: 200 })
    await assert.rejects(() => get('/client/home', undefined, { silent: true }), /响应格式/)

    currentFetchImpl = async () => jsonResponse(123, 200)
    await assert.rejects(() => get('/client/home', undefined, { silent: true }), /响应格式/)

    currentFetchImpl = async () => new Response('{"code":1e400}', { status: 200 })
    await assert.rejects(() => get('/client/home', undefined, { silent: true }), /响应格式/)

    currentFetchImpl = async () => jsonResponse({ code: 200, data: 0 }, 200)
    assert.equal(await get('/client/home'), 0)

    currentFetchImpl = async () => jsonResponse({ data: { list: [1, 2] } }, 200)
    await assert.rejects(() => get('/client/home', undefined, { silent: true }), /响应格式/)
  } finally {
    globalThis.setTimeout = realSetTimeout
  }
})

test('非 2xx 的业务 401 清理令牌并重登', async () => {
  storageMap.set('yuzhua_client_token', 'expired-token')
  currentFetchImpl = async () => jsonResponse({ code: 401, msg: '会话过期' }, 401)
  await assert.rejects(
    () => get('/client/profile', undefined, { silent: true }),
    (err) => err.code === 401 && err.message === '会话过期'
  )
  assert.equal(storageMap.has('yuzhua_client_token'), false)
  assert.deepEqual(replaceCalls, ['/login?redirect=%2Fappointments%3Ftab%3Dall'])
})

test('列表重试一次，带阅读量的公告详情不重试', async () => {
  currentFetchImpl = async () => fetchCalls.length === 1 ? new Response('bad', {status: 503}) : jsonResponse({code: 200, data: 1})
  assert.equal(await get('/client/catalog/doctors'), 1)
  assert.equal(fetchCalls.length, 2)
  currentFetchImpl = async () => { throw new Error('offline') }
  await assert.rejects(get('/client/catalog/notices/{id}', undefined, {path: {id: 1}}))
  assert.equal(fetchCalls.length, 3)
})

test('取消退避和换号后的旧 401 均静默终止', async () => {
  const c = new AbortController()
  currentFetchImpl = async () => new Response('bad', {status: 502})
  const task = get('/client/catalog/doctors', undefined, {signal: c.signal})
  setTimeout(() => c.abort(), 10)
  await assert.rejects(task, {name: 'AbortError'})
  assert.equal(fetchCalls.length, 1)
  currentFetchImpl = async () => {
    storageMap.set('yuzhua_admin_token', 'new')
    return jsonResponse({code: 401})
  }
  await assert.rejects(get('/admin/auth/profile'), {name: 'AbortError'})
  assert.equal(storageMap.get('yuzhua_admin_token'), 'new')
  assert.deepEqual(replaceCalls, [])
})
