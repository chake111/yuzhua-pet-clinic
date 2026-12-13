import { get, put } from './http.ts'

export const catalogClinics = (silent = false) => get('/client/catalog/clinics', undefined, { silent })
export const catalogServices = () => get('/client/catalog/services')
export const updateServices = (id: number, itemIds: number[]) =>
  put('/admin/clinic/{id}/services', { itemIds }, { path: { id } })
