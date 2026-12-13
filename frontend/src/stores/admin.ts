import { ref, computed } from 'vue'
import { defineStore } from 'pinia'
import { consultSessions, consultUnread, login as adminLogin, profile as adminProfile } from '../api/admin.ts'
import type { LoginVo, RequestBody } from '@/api/types'
import { createSession } from './session.ts'

const USER_KEY = 'yuzhua_admin_user'

export const useAdminStore = defineStore('admin', () => {
  const { token, user, apply, refresh, logout } = createSession<LoginVo>({
    kind: 'admin',
    userKey: USER_KEY,
    fetchProfile: adminProfile
  })

  const logged = computed(() => !!token.value)
  const role = computed(() => user.value?.role ?? '')
  const isAdmin = computed(() => user.value?.role === 'ADMIN')
  const isClinicAdmin = computed(() => isAdmin.value && user.value?.clinicId != null)
  const isDoctor = computed(() => user.value?.role === 'DOCTOR')
  const doctorId = computed(() => user.value?.doctorId)
  const name = computed(() => user.value?.name || user.value?.username || '')

  async function login(form: RequestBody<'/admin/auth/login', 'post'>, doctorOnly = false): Promise<LoginVo> {
    const vo = await adminLogin(form)
    if (doctorOnly && vo.role !== 'DOCTOR') throw new Error('请使用医生账号登录，院务人员请前往管理端。')
    apply(vo)
    return vo
  }

  const unread = ref(0)
  const pending = ref(0)
  let loading: Promise<number> | undefined
  function refreshUnread() {
    if (!isDoctor.value || !token.value) {
      unread.value = pending.value = 0
      return Promise.resolve(0)
    }
    if (loading) return loading
    const identity = token.value
    loading = Promise.all([consultUnread(), consultSessions({ status: 0, pageNum: 1, pageSize: 1 })])
      .then(([count, queue]) => {
        if (identity !== token.value) return 0
        pending.value = queue.total
        unread.value = count || 0
        return unread.value
      }).finally(() => { loading = undefined })
    return loading
  }

  return { unread, pending, refreshUnread, token, user, logged, role, isAdmin, isClinicAdmin, isDoctor, doctorId, name, login, apply, refresh, logout }
})
