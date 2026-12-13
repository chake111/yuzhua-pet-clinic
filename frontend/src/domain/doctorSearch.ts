import type { LocationQuery } from 'vue-router'
import type { QueryParams } from '../api/types.ts'

export interface DoctorFilters {
  sort: string
  departmentId?: number
  onlineOnly: boolean
  hasSlots: boolean
  serviceItemId?: number
  date: string
  period?: number
}

export const DOCTORS_PER_PAGE = 10

export function readDoctorSearch(query: LocationQuery) {
  const date = typeof query.date === 'string' ? query.date : ''
  const period = Number(query.period) || undefined
  const filters: DoctorFilters = {
    sort: typeof query.sort === 'string' ? query.sort : '',
    departmentId: typeof query.departmentId === 'string' && query.departmentId ? Number(query.departmentId) : undefined,
    onlineOnly: query.onlineOnly === '1',
    hasSlots: !date && !period && query.hasSlots === '1',
    serviceItemId: Number(query.serviceItemId) || undefined,
    date,
    period
  }
  return {
    online: query.serviceMode === 'ONLINE',
    keyword: typeof query.keyword === 'string' ? query.keyword : '',
    page: Math.max(1, typeof query.page === 'string' ? parseInt(query.page, 10) || 1 : 1),
    filters
  }
}

interface ClinicPreference {
  clinicId?: number
  order: number[]
  byLocation: boolean
}

// 原因: 选择日期或时段就要求有余号，只有用户主动选的“近7天有号”才写入网址。
function visitAvailability(filters: DoctorFilters, clinic: ClinicPreference) {
  const { sort, date, period, hasSlots } = filters
  return {
    clinicId: clinic.clinicId,
    clinicOrder: sort && clinic.byLocation ? undefined : clinic.order,
    hasSlots: hasSlots || Boolean(date) || Boolean(period) || undefined
  }
}

export function doctorQueries(
  { online, keyword, page, filters }: ReturnType<typeof readDoctorSearch>,
  { petId, referralId }: LocationQuery,
  clinic: ClinicPreference
) {
  const { departmentId, sort, onlineOnly, hasSlots, serviceItemId, date, period } = filters
  const visit = online ? {} : { serviceItemId, date: date || undefined, period }
  const detail = { petId, referralId, serviceMode: online ? 'ONLINE' : undefined, ...visit }
  const shared = { keyword: keyword || undefined, departmentId, sort: sort || undefined }
  const list = {
    ...detail,
    onlineOnly: onlineOnly ? '1' : undefined,
    hasSlots: !online && hasSlots ? '1' : undefined,
    ...shared,
    page: page > 1 ? page : undefined
  }

  const request: QueryParams<'/client/catalog/doctors', 'get'> = {
    serviceMode: online ? 'ONLINE' : 'VISIT',
    ...visit,
    ...shared,
    ...(online ? {} : visitAvailability(filters, clinic)),
    onlineOnly: onlineOnly || undefined,
    pageNum: page,
    pageSize: DOCTORS_PER_PAGE
  }
  return { list, detail, request }
}
