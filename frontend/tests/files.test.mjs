import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { uploadFile } from '../src/api/common.ts'
import { clearFileUrls, imageUrl } from '../src/api/fileUrls.ts'

const id = 'a'.repeat(32)
const url = '/api/common/files/' + id + '/access'
const tmp = '/storage/tmp/1/' + id + '?signed'
const protectedUrl = '/storage/protected/1/' + id + '?signed'
const file = new File(['GIF89asample'], 'demo.gif', { type: 'image/gif' })
const success = data => Response.json({ code: 200, data })
let token
let requests

beforeEach(() => {
  token = 'local-client'
  requests = []
  clearFileUrls()
  globalThis.localStorage = { getItem: () => token }
  globalThis.location = { pathname: '/me' }
  globalThis.fetch = async (path, options) => {
    requests.push([path, options])
    if (path.endsWith('/presign')) return success({ id, url: tmp, expiresIn: 300 })
    if (path.endsWith('/confirm')) return success({ url })
    if (path === tmp) return new Response('', { headers: { etag: '"version"' } })
    if (path === url) return success({ url: protectedUrl })
    if (path === protectedUrl) return new Response(file)
    throw new Error('unexpected request')
  }
})

test('上传签名携带用途大小和校验和，直传隔离 Cookie 及 JWT，确认仅保存稳定路径', async () => {
  assert.deepEqual(await uploadFile(file, 'client', 'MESSAGE', 2), { url })
  const [sign, put, confirm] = requests
  assert.deepEqual(requests.map(([path]) => path), ['/api/common/upload/presign', tmp, '/api/common/upload/confirm'])
  assert.equal(sign[1].headers.Authorization, 'Bearer local-client')
  const body = JSON.parse(sign[1].body)
  assert.match(body.sha256, /^[a-f0-9]{64}$/)
  assert.equal(body.size, file.size)
  assert.equal(body.clinicId, 2)
  assert.equal(body.purpose, 'MESSAGE')
  assert.equal(put[1].method, 'PUT')
  assert.equal(put[1].credentials, 'omit')
  assert.equal(put[1].headers, undefined)
  assert.deepEqual(JSON.parse(confirm[1].body), { id, etag: 'version' })
})

test('上传中切换登录身份时丢弃结果，不继续向新账号提交', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async (...args) => {
    const response = await original(...args)
    if (args[0] === tmp) token = 'changed'
    return response
  }
  await assert.rejects(uploadFile(file, 'client', 'BOOKING'), { name: 'AbortError' })
  assert.equal(requests.length, 2)
})

test('直传未返回版本时停止确认，超限图片在浏览器阻止', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async (...args) => args[0] === tmp ? new Response('') : original(...args)
  await assert.rejects(uploadFile(file), /上传中断/)
  await assert.rejects(uploadFile(new File([new Uint8Array(5242881)], 'demo.gif', { type: 'image/gif' })), /5 MB/)
  assert.equal(requests.length, 1)
})

test('在隐藏、重新连接及换账号时废弃历史预览，保留种子图路径', async () => {
  assert.equal(imageUrl('/api/uploads/seed/doctor.jpg'), '/api/uploads/seed/doctor.jpg')
  imageUrl(url)
  await setImmediate()
  await setImmediate()
  const first = imageUrl(url)
  assert.match(first, /^blob:/)
  assert.equal(requests[0][1].headers.Authorization, 'Bearer local-client')
  assert.equal(requests[1][1].credentials, 'omit')
  token = 'another'
  assert.notEqual(imageUrl(url), first)
  await setImmediate()
  assert.equal(requests[2][1].headers.Authorization, 'Bearer another')
  clearFileUrls()
  await setImmediate()
  assert.notEqual(imageUrl(url), first)
  clearFileUrls()
})
