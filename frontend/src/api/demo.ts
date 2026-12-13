import { get, post, put } from './http.ts'
import type { Schema } from './types'

const headers = { 'X-Yuzhua-Demo': '1' }
export const demoSession = (data: Schema<'Session'>) => post('/demo/session', data, { headers })
export const resetDemo = () => post('/demo/reset', undefined, { headers })
export const catalogClinics = () => get('/client/catalog/clinics')
export const catalogServices = () => get('/client/catalog/services')
export const updateServices = (id: number, itemIds: number[]) =>
  put('/admin/clinic/{id}/services', { itemIds }, { path: { id } })
