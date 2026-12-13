import { confirmation } from '../src/utils/confirmation.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  area, chooseArea, clinicId, clinicMap, clinicOrder, clinics, confirmClinicDistance,
  distanceLabel, locate, mode, straightLineKm
} from '../src/composables/nearby.ts'

const point = { latitude: 31.1, longitude: 121.1 }
const near = { ...point, id: 2, name: '北院', address: '北路', area: '北', status: 1 }
const far = { ...point, latitude: 32, id: 1, name: '南院', area: '南', status: 1, address: '测试路' }
clinics.value = [far, near, { ...near, id: 3, status: 0 }]

function geo(getCurrentPosition) {
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } })
}

test('定位回调迟到时保留手选院区和距离确认结果', async () => {
  let resolve
  geo(fn => { resolve = fn })
  locate()
  assert.equal(mode.value, 'pending')
  chooseArea('南', 1)
  resolve({ coords: point })
  assert.equal(mode.value, 'manual')
  assert.equal(area.value, '南')
  assert.equal(clinicId.value, 1)
  assert.deepEqual(clinicOrder.value, [1])
  assert.equal(distanceLabel(far), '')
  assert.equal(await confirmClinicDistance(far.id, 2), true)
})

test('拒绝、超时和浏览器异常时仍可继续浏览', () => {
  for (const [code, expected] of [[1, 'denied'], [2, 'unavailable'], [3, 'unavailable']]) {
    geo((_, fail) => fail({ code }))
    locate(true)
    assert.equal(mode.value, expected)
    assert.deepEqual(clinicOrder.value, [])
  }
  geo(() => { throw Error('denied') })
  locate(true)
  assert.equal(mode.value, 'unavailable')
})

test('只传营业院区排序，地图只带目标坐标，远距确认允许取消和重试', async t => {
  let prompts = 0
  t.mock.method(confirmation, 'ask', async () => ++prompts > 1)
  geo(fn => fn({ coords: point }))
  locate(true)
  assert.deepEqual(clinicOrder.value, [2, 1])
  assert.equal(straightLineKm(point, near), 0)
  assert.match(distanceLabel(near), /0 米/)
  assert.match(distanceLabel(far), /100.1 公里/)
  assert.equal(new URL(clinicMap(far)).searchParams.get('position'), '121.1,32')
  assert.equal(await confirmClinicDistance(near.id, 1), true)
  assert.equal(await confirmClinicDistance(far.id, 1), false)
  assert.equal(await confirmClinicDistance(far.id, 1), true)
  assert.equal(await confirmClinicDistance(far.id, 1), true)
  assert.equal(prompts, 2)
  assert.equal(await confirmClinicDistance(far.id, 2), true)
  assert.equal(prompts, 3)
})

test('定位中可等待或手选院区，缺少地址时阻止提交', async t => {
  let finish
  geo(fn => { finish = fn })
  locate(true)
  const ask = t.mock.method(confirmation, 'ask', async () => false)
  assert.equal(await confirmClinicDistance(far.id), false)
  assert.equal(mode.value, 'pending')
  ask.mock.mockImplementation(async () => true)
  assert.equal(await confirmClinicDistance(404), false)
  assert.equal(await confirmClinicDistance(far.id), true)
  finish({ coords: point })
  assert.equal(clinicId.value, far.id)
  assert.equal(mode.value, 'manual')
})

test('等待远距确认时切换院区，旧确认失效', async t => {
  geo(done => done({ coords: point }))
  locate(true)
  const answer = Promise.withResolvers()
  t.mock.method(confirmation, 'ask', () => answer.promise)
  const accepted = confirmClinicDistance(far.id, 3)
  chooseArea('北', near.id)
  answer.resolve(true)
  assert.equal(await accepted, false)
  assert.equal(clinicId.value, near.id)
})
