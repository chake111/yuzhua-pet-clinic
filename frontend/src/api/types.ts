import type { components, paths } from './schema.d.ts'

export type HttpMethod = 'get' | 'post' | 'put' | 'delete'

export type Schema<K extends keyof components['schemas']> = components['schemas'][K]

export type PathsWithMethod<M extends HttpMethod> = {
  [P in keyof paths]: [NonNullable<paths[P][M]>] extends [never] ? never : P
}[keyof paths]

type Operation<P extends keyof paths, M extends HttpMethod> = NonNullable<paths[P][M]>

export type PathParams<P extends keyof paths, M extends HttpMethod> = Operation<P, M> extends {
  parameters: { path: infer PP }
}
  ? PP
  : never

type RawQuery<Op> = Op extends { parameters: { query?: infer Q } } ? NonNullable<Q> : never

type FlattenQuery<Q> = [Q] extends [never]
  ? never
  : Q extends { query: infer Inner }
    ? Omit<Q, 'query'> & Inner
    : Q

export type QueryParams<P extends keyof paths, M extends HttpMethod> = FlattenQuery<RawQuery<Operation<P, M>>>

export type RequestBody<P extends keyof paths, M extends HttpMethod> = Operation<P, M> extends {
  requestBody: { content: { 'application/json': infer B } }
}
  ? B
  : Operation<P, M> extends { requestBody?: { content: { 'application/json': infer B } } }
    ? B | undefined
    : never

type JsonLikeContent<C> = C extends { 'application/json': infer T }
  ? T
  : C extends { '*/*': infer T }
    ? T
    : never

export type ResponseEnvelope<P extends keyof paths, M extends HttpMethod> = Operation<P, M> extends {
  responses: { 200: { content: infer C } }
}
  ? JsonLikeContent<C>
  : never

export type UnwrapApiResult<R> = R extends { data: infer T }
  ? T
  : 'data' extends keyof R
    ? R extends { data?: infer T }
      ? T | undefined
      : never
    : R extends { code: number; msg: string }
      ? void
      : never

export type ResponseData<P extends keyof paths, M extends HttpMethod> = UnwrapApiResult<ResponseEnvelope<P, M>>

export type AuthKind = 'client' | 'admin'

export type ConsultWsClientFrame = Schema<'ConsultWsClientFrame'>
export type ConsultWsServerFrame = Schema<'ConsultWsServerFrame'>

export type DoctorVo = Schema<'DoctorVo'>
export type AdminDoctorDetailVo = Schema<'AdminDoctorDetailVo'>
export type DepartmentVo = Schema<'DepartmentVo'>
export type NoticeVo = Schema<'NoticeVo'>
export type AppointmentVo = Schema<'AppointmentVo'>
export type MedicalRecordVo = Schema<'MedicalRecordVo'>
export type PetVo = Schema<'PetVo'>
export type ScheduleVo = Schema<'ScheduleVo'>
export type ReviewVo = Schema<'ReviewVo'>
export type UserVo = Schema<'UserVo'>
export type UserDetailVo = Schema<'UserDetailVo'>
export type LoginVo = Schema<'LoginVo'>
export type HomeVo = Schema<'HomeVo'>
export type DashboardVo = Schema<'DashboardVo'>
export type ConsultSessionVo = Schema<'ConsultSessionVo'>
export type ConsultMessageVo = Schema<'ConsultMessageVo'>
export type UploadVo = Schema<'UploadVo'>
export type PetForm = Schema<'PetForm'>
export type MedicalRecordForm = Schema<'MedicalRecordForm'>
