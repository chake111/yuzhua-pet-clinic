import { confirmation } from '../utils/confirmation.ts'
import { computed, shallowRef } from 'vue'
import { clinicAddress } from '../utils/format.ts'
import { catalogClinics, catalogServices } from '../api/catalog.ts'

export interface ServiceItem { id: number; name: string }
interface Point { latitude: number; longitude: number }
export interface Clinic extends Point {
  id: number
  name: string
  area: string
  address: string
  phone: string
  status: number
  serviceItemIds: number[]
}
type LocationMode = 'initial' | 'pending' | 'denied' | 'unavailable' | 'manual' | 'current'

export const clinics = shallowRef<Clinic[]>([])
export const area = shallowRef('')
export const clinicId = shallowRef<number>()
export const mode = shallowRef<LocationMode>('initial')
const point = shallowRef<Point>()
let lastFix = 0
let request = 0
let confirmed = ''
let inFlight: Promise<Clinic[]> | undefined

export function listClinics(): Promise<Clinic[]> {
  if (inFlight) return inFlight
  inFlight = catalogClinics(true).then(rows => {
    clinics.value = Array.isArray(rows) ? rows : []
    if (clinicId.value && !clinics.value.some(c => c.id === clinicId.value && c.status === 1)) {
      chooseArea('')
    }
    return clinics.value
  }).finally(() => { inFlight = undefined })
  return inFlight
}

export async function listServices(): Promise<ServiceItem[]> {
  const items = await catalogServices()
  return Array.isArray(items) ? items : []
}

export function straightLineKm(from: Point, to: Point): number {
  const rad = Math.PI / 180
  const dx = Math.sin((from.longitude - to.longitude) * rad / 2)
  const dy = Math.sin((from.latitude - to.latitude) * rad / 2)
  const sum = dy ** 2 + Math.cos(from.latitude * rad) * Math.cos(to.latitude * rad) * dx ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(sum)))
}

function reset(next: LocationMode, location?: Point) {
  request++
  confirmed = ''
  mode.value = next
  point.value = location
  area.value = ''
  clinicId.value = undefined
}

export function chooseArea(value: string, id?: number) {
  reset('manual')
  area.value = value
  clinicId.value = id
}

export function locate(force = false) {
  if (!force && mode.value !== 'initial' &&
      (mode.value !== 'current' || Date.now() - lastFix < 600_000)) return
  if (!navigator.geolocation) return reset('unavailable')
  reset('pending')
  const stamp = request
  const failed = (error?: GeolocationPositionError) => {
    if (stamp === request) reset(error?.code === 1 ? 'denied' : 'unavailable')
  }
  const ready = ({ coords }: GeolocationPosition) => {
    if (stamp !== request) return
    if (!Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude)) return failed()
    lastFix = Date.now()
    reset('current', { latitude: coords.latitude, longitude: coords.longitude })
  }
  try {
    navigator.geolocation.getCurrentPosition(ready, failed, { timeout: 8000, maximumAge: 60_000 })
  } catch {
    failed()
  }
}

export const clinicOrder = computed(() => {
  const current = point.value
  const selected = area.value
  const open = clinics.value.filter(c => c.status === 1)
  if (current) {
    return open.sort((a, b) => straightLineKm(current, a) - straightLineKm(current, b) || a.id - b.id)
      .map(c => c.id)
  }
  return selected ? open.filter(c => c.area === selected).map(c => c.id) : []
})

export function distanceLabel(clinic: Clinic): string {
  if (!point.value) return ''
  const km = straightLineKm(point.value, clinic)
  if (!Number.isFinite(km)) return ''
  return '直线距离 ' +
    (km < 1 ? Math.round(km * 1000) + ' 米' : km.toFixed(1) + ' 公里')
}

export function clinicMap(clinic: Clinic) {
  const pos = [clinic.longitude, clinic.latitude].join(',')
  return 'https://uri.amap.com/marker?position=' + pos + '&coordinate=wgs84&name=' +
    encodeURIComponent(clinic.name + '（请勿前往）')
}

export async function confirmClinicDistance(id?: number | null, scheduleId?: number | null, deadline = ''): Promise<boolean> {
  const clinic = clinics.value.find(c => c.id === id && c.status === 1)
  if (!clinic?.address?.trim()) return false
  const stamp = request
  const current = () => request === stamp && clinics.value.includes(clinic) && clinic.status === 1
  if (mode.value === 'pending') return confirmPendingLocation(clinic, scheduleId, deadline)
  if (!point.value || mode.value !== 'current' || straightLineKm(point.value, clinic) <= 10) return true
  const key = [id, scheduleId, clinic.address, deadline].join('-')
  if (key === confirmed) return true
  const accepted = await confirmation.ask(clinic.name + '（' + clinicAddress(clinic.address) + '）距您较远，' +
    distanceLabel(clinic) + '。' + deadline + '确认继续预约？取消后可换近院。', '确认就诊距离')
  if (!accepted || !current()) return false
  confirmed = key
  return true
}

async function confirmPendingLocation(clinic: Clinic, scheduleId: number | null | undefined, deadline: string) {
  const stamp = request
  const accepted = await confirmation.ask('定位中，取消可等待定位。确认手动选择' + clinic.name + '（' +
    clinicAddress(clinic.address) + '）？' + deadline, '确认院区')
  if (!accepted || !clinics.value.includes(clinic) || clinic.status !== 1) return false
  // 原因: 定位先于弹窗确认返回时，按最新距离重新判断。
  if (point.value && request === stamp + 1) return confirmClinicDistance(clinic.id, scheduleId, deadline)
  if (request !== stamp) return false
  chooseArea(clinic.area, clinic.id)
  return true
}
