import { post } from './http.ts'
import type { Schema } from './types'

const headers = { 'X-Yuzhua-Demo': '1' }
export const demoSession = (data: Schema<'Session'>) => post('/demo/session', data, { headers })
export const resetDemo = () => post('/demo/reset', undefined, { headers })
