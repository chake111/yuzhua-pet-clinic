import assert from 'node:assert/strict'
import { test } from 'node:test'
import { doctorQueries, readDoctorSearch } from '../src/domain/doctorSearch.ts'

const location = { clinicId: 2, order: [2, 1], byLocation: true }

function queries(query, clinic = location) {
  return doctorQueries(readDoctorSearch(query), query, clinic)
}

test('指定日期保留服务和转诊上下文，余号条件只传给列表接口', () => {
  const query = {
    petId: '5', referralId: '10', serviceItemId: '2', date: '2026-12-13',
    keyword: '骨科', departmentId: '4', page: '2', hasSlots: '1'
  }
  const { list, detail, request } = queries(query)
  assert.equal(list.hasSlots, undefined)
  assert.equal(list.page, 2)
  assert.equal(list.keyword, query.keyword)
  assert.equal(list.departmentId, 4)
  assert.equal(request.hasSlots, true)
  assert.equal(request.pageNum, 2)
  assert.equal(request.serviceItemId, 2)
  assert.equal(request.date, query.date)
  assert.equal(detail.date, query.date)
  assert.equal(detail.serviceItemId, 2)
  assert.equal(detail.petId, query.petId)
  assert.equal(detail.referralId, query.referralId)
  for (const key of ['keyword', 'departmentId', 'page', 'hasSlots']) assert.ok(!(key in detail))
  for (const key of ['petId', 'referralId']) assert.ok(!(key in request))
})

test('近七天快捷条件、仅选时段和无筛选可从网址分别恢复', () => {
  const quick = queries({ hasSlots: '1' })
  assert.equal(quick.list.hasSlots, '1')
  assert.equal(quick.request.hasSlots, true)
  const afternoon = queries({ period: '2' })
  assert.equal(afternoon.detail.period, 2)
  assert.equal(afternoon.request.hasSlots, true)
  assert.equal(afternoon.list.hasSlots, undefined)
  const initial = queries({ page: '-5' })
  assert.equal(initial.request.pageNum, 1)
  assert.equal(initial.list.page, undefined)
  assert.equal(initial.request.hasSlots, undefined)
})

test('手动排序覆盖自动距离排序，保留手选院区，网址不含定位顺序', () => {
  const { list, detail, request } = queries({ sort: 'fee_asc' })
  assert.equal(request.sort, 'fee_asc')
  assert.equal(request.clinicId, 2)
  assert.equal(request.clinicOrder, undefined)
  assert.deepEqual(queries({}).request.clinicOrder, [2, 1])
  assert.deepEqual(queries({ sort: 'rating' }, { ...location, byLocation: false }).request.clinicOrder, [2, 1])
  for (const url of [list, detail]) {
    assert.ok(!('clinicId' in url))
    assert.ok(!('clinicOrder' in url))
  }
})

test('图文问诊可筛选在线医生，忽略到院日期、服务、地点与余号', () => {
  const { list, detail, request } = queries({
    serviceMode: 'ONLINE', onlineOnly: '1', serviceItemId: '4', period: '1', date: '2026-12-13', hasSlots: '1'
  })
  assert.equal(list.onlineOnly, '1')
  assert.equal(request.onlineOnly, true)
  for (const params of [list, detail, request]) {
    assert.equal(params.serviceMode, 'ONLINE')
    for (const key of ['date', 'period', 'serviceItemId', 'clinicOrder', 'clinicId', 'hasSlots']) {
      assert.equal(params[key], undefined)
    }
  }
})
