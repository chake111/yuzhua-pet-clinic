import { del, get, post, put } from './http.ts'
import type { HttpCallConfig } from './http'
import type { QueryParams, RequestBody } from './types'

export const login = (d: RequestBody<'/client/auth/login', 'post'>) => post('/client/auth/login', d)
export const register = (d: RequestBody<'/client/auth/register', 'post'>) => post('/client/auth/register', d)
export const profile = () => get('/client/auth/profile')
export const updateProfile = (d: RequestBody<'/client/auth/profile', 'put'>) => put('/client/auth/profile', d)
export const changePassword = (d: RequestBody<'/client/auth/password', 'put'>) => put('/client/auth/password', d)

export const departments = () => get('/client/catalog/departments')
export const doctors = (params?: QueryParams<'/client/catalog/doctors', 'get'>) => get('/client/catalog/doctors', params)
export const doctorDetail = (id: number) => get('/client/catalog/doctors/{id}', undefined, { path: { id } })
export const doctorReviews = (id: number, params?: QueryParams<'/client/catalog/doctors/{id}/reviews', 'get'>) =>
  get('/client/catalog/doctors/{id}/reviews', params, { path: { id } })
export const doctorSchedules = (id: number, params?: QueryParams<'/client/catalog/doctors/{id}/schedules', 'get'>) =>
  get('/client/catalog/doctors/{id}/schedules', params, { path: { id } })
export const homeData = () => get('/client/catalog/home')
export const notices = (params?: QueryParams<'/client/catalog/notices', 'get'>) => get('/client/catalog/notices', params)
export const noticeDetail = (id: number) => get('/client/catalog/notices/{id}', undefined, { path: { id } })

export const pets = () => get('/client/pet')
export const createPet = (d: RequestBody<'/client/pet', 'post'>) => post('/client/pet', d)
export const updatePet = (id: number, d: RequestBody<'/client/pet/{id}', 'put'>) =>
  put('/client/pet/{id}', d, { path: { id } })
export const removePet = (id: number) => del('/client/pet/{id}', { path: { id } })

export const resolveAppointment = (key: string) =>
  post('/client/appointment/resolve', undefined, { headers: { 'Idempotency-Key': key }, silent: true })
export const createAppointment = (d: RequestBody<'/client/appointment', 'post'>, config?: HttpCallConfig) =>
  post('/client/appointment', d, config)
export const createPayment = (appointmentId: number, channel: 'MOCK' | 'ALIPAY') =>
  post('/client/payments', { appointmentId, channel }, { silent: true })
export const paymentDetail = (payNo: string) => get('/client/payments/{payNo}', undefined, { path: { payNo }, silent: true })
export const payAppointment = (id: number, config?: HttpCallConfig) =>
  post('/client/appointment/{id}/pay', undefined, { ...config, path: { id } })
export const cancelAppointment = (id: number, d?: RequestBody<'/client/appointment/{id}/cancel', 'post'>) =>
  post('/client/appointment/{id}/cancel', d, { path: { id } })
export const appointmentPage = (params?: QueryParams<'/client/appointment/page', 'get'>) =>
  get('/client/appointment/page', params)
export const appointmentDetail = (id: number, config?: HttpCallConfig) =>
  get('/client/appointment/{id}', undefined, { ...config, path: { id } })
export const appointmentRecord = (id: number) =>
  get('/client/appointment/{id}/record', undefined, { path: { id } })

export const recordPage = (params?: QueryParams<'/client/record/page', 'get'>) => get('/client/record/page', params)
export const recordDetail = (id: number) => get('/client/record/{id}', undefined, { path: { id } })
export const submitReview = (d: RequestBody<'/client/review', 'post'>) => post('/client/review', d)
export const consultSessions = (params?: QueryParams<'/client/consult/sessions', 'get'>) =>
  get('/client/consult/sessions', params)
export const consultDetail = (id: number) => get('/client/consult/sessions/{id}', undefined, { path: { id } })
export const createConsult = (d: RequestBody<'/client/consult/sessions', 'post'>) => post('/client/consult/sessions', d)
export const consultUnread = () => get('/client/consult/unread', undefined, { silent: true })
export const consultMessages = (id: number, params?: QueryParams<'/client/consult/{id}/messages', 'get'>) =>
  get('/client/consult/{id}/messages', params, { path: { id } })
export const closeConsult = (id: number) => post('/client/consult/{id}/close', undefined, { path: { id } })
export const clinicalGrants = () => get('/client/clinical-grants')
export const revokeGrant = (id: number) => post('/client/clinical-grants/{id}/revoke', undefined, { path: { id } })
