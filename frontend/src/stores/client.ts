import { computed } from 'vue'
import { defineStore } from 'pinia'
import * as userApi from '@/api/user'
import type { LoginVo, RequestBody, UserVo } from '@/api/types'
import { createSession } from '@/stores/session'

type ClientSessionUser = LoginVo & Partial<UserVo>

const USER_KEY = 'yuzhua_client_user'

export const useUserStore = defineStore('client', () => {
  const { token, user, apply, refresh, logout } = createSession<ClientSessionUser>({
    kind: 'client',
    userKey: USER_KEY,
    fetchProfile: userApi.profile
  })

  const logged = computed(() => !!token.value)
  const userId = computed(() => user.value?.id)
  // 原因: LoginVo 的 name 仅是登录瞬间快照，改资料后更新的是 nickname，必须优先读取
  const nickname = computed(
    () => user.value?.nickname || user.value?.name || user.value?.username || ''
  )

  async function login(form: RequestBody<'/client/auth/login', 'post'>): Promise<LoginVo> {
    const vo = await userApi.login(form)
    apply(vo)
    return vo
  }

  async function register(form: RequestBody<'/client/auth/register', 'post'>): Promise<LoginVo> {
    const vo = await userApi.register(form)
    apply(vo)
    return vo
  }

  return { token, user, logged, userId, nickname, login, register, apply, refresh, logout }
})
