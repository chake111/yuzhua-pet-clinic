import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalogClinics, catalogServices, demoSession, resetDemo, updateServices } from '../src/api/demo.ts'

test('切换与重置体验使用独立请求头，服务维护只更新指定院区', async () => {
  const calls = []
  globalThis.localStorage = { getItem: key => key.includes('admin') ? 'admin' : 'owner' }
  globalThis.location = { pathname: '/' }
  globalThis.fetch = async (url, init) => {
    calls.push({ url, ...init })
    return Response.json({ code: 200, data: {} })
  }
  await catalogClinics()
  await catalogServices()
  await demoSession({ role: 'OWNER' })
  await resetDemo()
  await updateServices(2, [4])
  assert.deepEqual(calls.map(c => [c.method, c.url]), [
    ['GET', '/api/client/catalog/clinics'],
    ['GET', '/api/client/catalog/services'],
    ['POST', '/api/demo/session'],
    ['POST', '/api/demo/reset'],
    ['PUT', '/api/admin/clinic/2/services']
  ])
  assert.deepEqual(calls.map(c => c.headers['X-Yuzhua-Demo']), [undefined, undefined, '1', '1', undefined])
  assert.deepEqual(JSON.parse(calls[2].body), { role: 'OWNER' })
  assert.deepEqual(JSON.parse(calls[4].body), { itemIds: [4] })
})
