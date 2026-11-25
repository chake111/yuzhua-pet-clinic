import { computed } from 'vue'
import { defineStore } from 'pinia'
import { login as adminLogin, profile as adminProfile } from '@/api/admin'
import type { LoginVo, RequestBody } from '@/api/types'
import { createSession } from '@/stores/session'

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
  const isDoctor = computed(() => user.value?.role === 'DOCTOR')
  const doctorId = computed(() => user.value?.doctorId)
  const name = computed(() => user.value?.name || user.value?.username || '')

  async function login(form: RequestBody<'/admin/auth/login', 'post'>): Promise<LoginVo> {
    const vo = await adminLogin(form)
    apply(vo)
    return vo
  }

  return { token, user, logged, role, isAdmin, isDoctor, doctorId, name, login, apply, refresh, logout }
})
