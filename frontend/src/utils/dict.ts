import type { Schema } from '../api/types.ts'

export interface StatusMeta {
  readonly text: string
  readonly tag?: string
}

export type DictEntry = string | StatusMeta
export type DictMap = Record<string | number, DictEntry>

export interface DictOption {
  readonly value: number
  readonly label: string
}

export const APPT_STATUS = {
  0: { text: '待接诊', tag: 'warning' },
  1: { text: '就诊中', tag: 'ongoing' },
  2: { text: '已完成', tag: 'success' },
  3: { text: '已取消', tag: 'terminated' },
  4: { text: '未到诊', tag: 'terminated' }
} as const satisfies Record<Schema<'AppointmentStatus'>, StatusMeta>

export const PAY_STATUS = {
  0: { text: '未支付', tag: 'warning' },
  1: { text: '已支付', tag: 'success' },
  2: { text: '已退款', tag: 'terminated' }
} as const satisfies Record<Schema<'PayStatus'>, StatusMeta>

export const CONSULT_TYPE = { 1: '在线图文问诊', 2: '到院门诊' } as const satisfies Record<Schema<'ConsultType'>, string>

export const PERIOD = { 1: '上午', 2: '下午', 3: '夜间' } as const satisfies Record<Schema<'SchedulePeriod'>, string>

export const SESSION_STATUS = {
  0: { text: '待接诊', tag: 'warning' },
  1: { text: '进行中', tag: 'ongoing' },
  2: { text: '已结束', tag: 'terminated' }
} as const satisfies Record<Schema<'ConsultSessionStatus'>, StatusMeta>

export const MODERATE_STATUS = {
  0: { text: '未处置', tag: 'success' },
  1: { text: '无效关闭', tag: 'warning' },
  2: { text: '违规屏蔽', tag: 'danger' }
} as const satisfies Record<Schema<'ConsultModerationStatus'>, StatusMeta>

export const CONSULT_MSG_STATUS = {
  0: { text: '正常', tag: 'success' },
  1: { text: '已屏蔽', tag: 'danger' }
} as const satisfies Record<number, StatusMeta>

export const SPECIES = ['猫', '狗', '兔', '鸟', '爬行', '其他'] as const
export const PET_GENDER = { 0: '未知', 1: '公', 2: '母' } as const satisfies Record<number, string>
export const USER_GENDER = { 0: '保密', 1: '男', 2: '女' } as const satisfies Record<number, string>
export const VACCINE = {
  0: { text: '未接种', tag: 'warning' },
  1: { text: '部分接种', tag: 'warning' },
  2: { text: '已完成', tag: 'success' }
} as const satisfies Record<number, StatusMeta>
export const DEWORM = {
  0: { text: '待做', tag: 'warning' },
  1: { text: '已做', tag: 'success' }
} as const satisfies Record<number, StatusMeta>

export const WORK_STATUS = { 0: { text: '停诊', tag: 'danger' }, 1: { text: '正常', tag: 'success' } } as const satisfies Record<Schema<'EnableStatus'>, StatusMeta>
export const ONLINE = { 0: '离线', 1: '在线' } as const satisfies Record<number, string>

export const REVIEW_STATUS = { 0: { text: '已隐藏', tag: 'terminated' }, 1: { text: '显示中', tag: 'success' } } as const satisfies Record<Schema<'EnableStatus'>, StatusMeta>
export const NOTICE_TYPE = { 1: '公告', 2: '活动', 3: '养宠科普' } as const satisfies Record<Schema<'NoticeType'>, string>
export const NOTICE_STATUS = {
  0: { text: '草稿', tag: 'terminated' },
  1: { text: '已发布', tag: 'success' },
  2: { text: '已下架', tag: 'warning' }
} as const satisfies Record<Schema<'NoticeStatus'>, StatusMeta>

export const ACCOUNT_STATUS = { 0: { text: '禁用', tag: 'danger' }, 1: { text: '正常', tag: 'success' } } as const satisfies Record<Schema<'EnableStatus'>, StatusMeta>
export const CANCEL_BY = { USER: '用户取消', DOCTOR: '医生取消', ADMIN: '管理员取消', CLINIC: '院方停诊', SYSTEM: '系统超时取消' } as const satisfies Record<Schema<'CancelSource'>, string>

export const options = (map: DictMap): DictOption[] =>
  Object.entries(map).map(([k, v]) => ({ value: Number(k), label: typeof v === 'string' ? v : v.text }))

export const text = (map: DictMap, key: string | number | null | undefined, fallback = '—'): string => {
  if (key === null || key === undefined) return fallback
  const entry = map[key]
  if (typeof entry === 'string') return entry
  return entry?.text ?? fallback
}

export const tagType = (map: DictMap, key: string | number | null | undefined): string => {
  if (key === null || key === undefined) return 'plain'
  const entry = map[key]
  if (!entry || typeof entry === 'string') return 'plain'
  return entry.tag ?? 'plain'
}
