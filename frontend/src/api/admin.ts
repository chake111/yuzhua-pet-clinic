import { del, get, patch, post, put } from './http.ts'
import type { QueryParams, RequestBody, Schema } from './types'

export const login = (d: RequestBody<'/admin/auth/login', 'post'>) => post('/admin/auth/login', d)
export const profile = () => get('/admin/auth/profile')
export const changePassword = (d: RequestBody<'/admin/auth/password', 'put'>) => put('/admin/auth/password', d)

export const dashboard = (days?: number) => get('/admin/stats/dashboard', days !== undefined ? { days } : undefined)

export const appointmentPage = (params?: QueryParams<'/admin/appointment/page', 'get'>) =>
  get('/admin/appointment/page', params)
export const visitFollowUps = (params: QueryParams<'/admin/appointment/follow-ups', 'get'>) =>
  get('/admin/appointment/follow-ups', params)
export const recordFollowUp = (id: number, data: Schema<'FollowUpForm'>) =>
  post('/admin/appointment/{id}/follow-up', data, { path: { id } })
export const refundEntries = (params: QueryParams<'/admin/appointment/refunds', 'get'>) =>
  get('/admin/appointment/refunds', params)
export const recheckRefund = (id: number, number: string) =>
  post('/admin/appointment/{id}/refunds/{number}/recheck', undefined, { path: { id, number } })
export const appointmentDetail = (id: number) => get('/admin/appointment/{id}', undefined, { path: { id } })
export const checkIn = (id: number) => post('/admin/appointment/{id}/check-in', undefined, { path: { id } })
export const cancelClinic = (id: number, reason: string) => post('/admin/schedule/{id}/cancel-clinic', { reason }, { path: { id } })
export const accept = (id: number) => post('/admin/appointment/{id}/accept', undefined, { path: { id } })
export const finish = (id: number) => post('/admin/appointment/{id}/finish', undefined, { path: { id } })
export const cancel = (id: number, d?: RequestBody<'/admin/appointment/{id}/cancel', 'post'>) =>
  post('/admin/appointment/{id}/cancel', d, { path: { id } })

export const schedulePage = (params?: QueryParams<'/admin/schedule/page', 'get'>) =>
  get('/admin/schedule/page', params)
export const createSchedule = (d: RequestBody<'/admin/schedule', 'post'>) => post('/admin/schedule', d)
export const batchSchedule = (d: RequestBody<'/admin/schedule/batch', 'post'>) => post('/admin/schedule/batch', d)
export const updateSchedule = (id: number, d: RequestBody<'/admin/schedule/{id}', 'put'>) =>
  put('/admin/schedule/{id}', d, { path: { id } })
export const removeSchedule = (id: number) => del('/admin/schedule/{id}', { path: { id } })
export const stopSchedule = (id: number) => put('/admin/schedule/{id}/stop', undefined, { path: { id } })
export const resumeSchedule = (id: number) => put('/admin/schedule/{id}/resume', undefined, { path: { id } })

export const doctorPage = (params?: QueryParams<'/admin/doctor/page', 'get'>) => get('/admin/doctor/page', params)
export const doctorDetail = (id: number) => get('/admin/doctor/{id}', undefined, { path: { id } })
export const createDoctor = (d: RequestBody<'/admin/doctor', 'post'>) => post('/admin/doctor', d)
export const updateDoctor = (id: number, d: RequestBody<'/admin/doctor/{id}', 'put'>) =>
  put('/admin/doctor/{id}', d, { path: { id } })
export const removeDoctor = (id: number) => del('/admin/doctor/{id}', { path: { id } })
export const toggleDoctor = (id: number, status: Schema<'EnableStatus'>) =>
  patch('/admin/doctor/{id}/status', { status }, { path: { id } })
export const refreshDoctorStats = (id: number) =>
  put('/admin/doctor/{id}/refresh-stats', undefined, { path: { id } })
export const departmentList = () => get('/admin/department/list')
export const departmentPage = (params?: QueryParams<'/admin/department/page', 'get'>) =>
  get('/admin/department/page', params)
export const createDepartment = (d: RequestBody<'/admin/department', 'post'>) => post('/admin/department', d)
export const updateDepartment = (id: number, d: RequestBody<'/admin/department/{id}', 'put'>) =>
  put('/admin/department/{id}', d, { path: { id } })
export const removeDepartment = (id: number) => del('/admin/department/{id}', { path: { id } })
export const toggleDepartment = (id: number, status: Schema<'EnableStatus'>) =>
  patch('/admin/department/{id}/status', { status }, { path: { id } })

export const recordPage = (params?: QueryParams<'/admin/record/page', 'get'>) => get('/admin/record/page', params)
export const recordDetail = (id: number) => get('/admin/record/{id}', undefined, { path: { id } })
export const recordOfAppointment = (appointmentId: number) =>
  get('/admin/record/appointment/{appointmentId}', undefined, { path: { appointmentId } })
export const saveRecord = (appointmentId: number, d: RequestBody<'/admin/record/appointment/{appointmentId}', 'post'>) =>
  post('/admin/record/appointment/{appointmentId}', d, { path: { appointmentId } })

export const reviewPage = (params?: QueryParams<'/admin/review/page', 'get'>) => get('/admin/review/page', params)
export const replyReview = (id: number, d: RequestBody<'/admin/review/{id}/reply', 'post'>) =>
  post('/admin/review/{id}/reply', d, { path: { id } })
export const reviewStatus = (id: number, status: Schema<'EnableStatus'>) =>
  patch('/admin/review/{id}/status', { status }, { path: { id } })

export const noticePage = (params?: QueryParams<'/admin/notice/page', 'get'>) => get('/admin/notice/page', params)
export const noticeDetail = (id: number) => get('/admin/notice/{id}', undefined, { path: { id } })
export const createNotice = (d: RequestBody<'/admin/notice', 'post'>) => post('/admin/notice', d)
export const updateNotice = (id: number, d: RequestBody<'/admin/notice/{id}', 'put'>) =>
  put('/admin/notice/{id}', d, { path: { id } })
export const noticeStatus = (id: number, status: Schema<'NoticeStatus'>) =>
  patch('/admin/notice/{id}/status', { status }, { path: { id } })
export const removeNotice = (id: number) => del('/admin/notice/{id}', { path: { id } })

export const userPage = (params?: QueryParams<'/admin/user/page', 'get'>) => get('/admin/user/page', params)
export const userDetail = (id: number) => get('/admin/user/{id}', undefined, { path: { id } })
export const userStatus = (id: number, status: Schema<'EnableStatus'>) =>
  patch('/admin/user/{id}/status', { status }, { path: { id } })

export const petPage = (params?: QueryParams<'/admin/pet/page', 'get'>) => get('/admin/pet/page', params)
export const updatePet = (id: number, d: RequestBody<'/admin/pet/{id}', 'put'>) =>
  put('/admin/pet/{id}', d, { path: { id } })
export const removePet = (id: number) => del('/admin/pet/{id}', { path: { id } })

export const consultSessions = (params?: QueryParams<'/admin/consult/sessions', 'get'>) =>
  get('/admin/consult/sessions', params)
export const consultDetail = (id: number) => get('/admin/consult/sessions/{id}', undefined, { path: { id } })
export const consultPage = (params?: QueryParams<'/admin/consult/page', 'get'>) => get('/admin/consult/page', params)
export const acceptConsult = (id: number) => post('/admin/consult/{id}/accept', undefined, { path: { id } })
export const closeConsult = (id: number, d?: RequestBody<'/admin/consult/{id}/close', 'post'>) =>
  post('/admin/consult/{id}/close', d, { path: { id } })
export const consultUnread = () => get('/admin/consult/unread', undefined, { silent: true })
export const consultMessages = (id: number, params?: QueryParams<'/admin/consult/{id}/messages', 'get'>) =>
  get('/admin/consult/{id}/messages', params, { path: { id } })
export const hideConsultMessage = (msgId: number, hidden: number, reason?: string) =>
  patch('/admin/consult/message/{msgId}/hidden', { hidden, reason }, { path: { msgId } })
export const moderateConsult = (id: number, moderateStatus: Schema<'ConsultModerationStatus'>, reason?: string) =>
  patch('/admin/consult/{id}/moderate', { moderateStatus, reason }, { path: { id } })

export const clinicalPet = (id: number, params: QueryParams<'/admin/pet/{id}/clinical', 'get'>) =>
  get('/admin/pet/{id}/clinical', params, { path: { id } })
export const clinicalHistory = (petId: number, params: QueryParams<'/admin/record/pet/{petId}', 'get'>) =>
  get('/admin/record/pet/{petId}', params, { path: { petId } })
