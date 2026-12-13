import { markRaw, type Component } from 'vue'
import {
  Avatar, Bell, Calendar, ChatDotRound, Clock, Collection, DataLine, Document,
  Notebook, OfficeBuilding, Star, Tickets, User
} from '@element-plus/icons-vue'

export interface MenuItem {
  to: string
  label: string
  icon: Component
  roles?: readonly string[]
  badge?: boolean
}

export const adminMenus: MenuItem[] = [
  { to: '/admin/dashboard', label: '工作台', icon: markRaw(DataLine) },
  { to: '/admin/appointments', label: '预约管理', icon: markRaw(Tickets) },
  { to: '/admin/schedule', label: '排班管理', icon: markRaw(Calendar), roles: ['ADMIN'] },
  { to: '/admin/my-schedule', label: '我的排班', icon: markRaw(Clock), roles: ['DOCTOR'] },
  { to: '/admin/doctors', label: '医生管理', icon: markRaw(Avatar), roles: ['ADMIN'] },
  { to: '/admin/users', label: '宠物主人', icon: markRaw(User), roles: ['ADMIN'] },
  { to: '/admin/pets', label: '宠物档案', icon: markRaw(Collection), roles: ['ADMIN'] },
  { to: '/admin/departments', label: '科室管理', icon: markRaw(OfficeBuilding), roles: ['ADMIN'] },
  { to: '/admin/records', label: '病历查询', icon: markRaw(Notebook) },
  { to: '/admin/reviews', label: '评价管理', icon: markRaw(Star) },
  { to: '/admin/consult-records', label: '问诊记录', icon: markRaw(Document), roles: ['ADMIN'] },
  { to: '/admin/consult', label: '问诊会话', icon: markRaw(ChatDotRound), roles: ['DOCTOR'], badge: true },
  { to: '/admin/notices', label: '公告科普', icon: markRaw(Bell), roles: ['ADMIN'] }
]
