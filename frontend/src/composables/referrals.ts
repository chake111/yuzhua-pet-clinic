import { get, post } from '../api/http.ts'

export const referralSummary = (appointmentId: number) =>
  get('/admin/consult/referral/{appointmentId}/summary', undefined, { path: { appointmentId }, silent: true })

export const revokeReferral = (id: number) =>
  post('/client/consult/referral/{id}/revoke', undefined, { path: { id } })
