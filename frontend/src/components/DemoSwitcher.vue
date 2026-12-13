<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { catalogClinics } from '@/api/catalog'
import { demoSession, resetDemo } from '@/api/demo'
import type { Schema } from '@/api/types'
import { clearFileUrls } from '@/api/fileUrls'
import { useAdminStore } from '@/stores/admin'
import { useUserStore } from '@/stores/client'
import { toast } from '@/utils/toast'

const roles = [
  ['OWNER', '宠主', '建档、预约与问诊'],
  ['DOCTOR', '接诊医生', '查看报到、接诊和病历'],
  ['CLINIC_ADMIN', '院区前台', '管理本院号源和报到'],
  ['HQ_ADMIN', '总部管理员', '管理集团与各院业务']
] as const
type Role = typeof roles[number][0]
const emit = defineEmits<{ switching: [value: boolean] }>()
const props = defineProps<{ choose: boolean }>()
const router = useRouter()
const owner = useUserStore()
const staff = useAdminStore()
const clinics = ref<Schema<'Clinic'>[]>([])
const clinicId = ref<number>()
onMounted(async () => {
  clinics.value = await catalogClinics()
  clinicId.value = staff.user?.clinicId ?? clinics.value[0]?.id
})
const opened = ref(false)
const resetting = ref(false)
const busy = ref(false)

async function enter(role: Role) {
  if (busy.value) return
  busy.value = true
  try {
    const local = role === 'DOCTOR' || role === 'CLINIC_ADMIN'
    const account = await demoSession({ role, clinicId: local ? clinicId.value : undefined })
    // 原因: 先卸载旧身份的受保护页面，防止换号期间用空令牌重挂页面并触发登录跳转
    emit('switching', true)
    await nextTick()
    clearFileUrls()
    if (role === 'OWNER') {
      staff.logout()
      owner.apply(account)
    } else {
      owner.logout()
      staff.apply(account)
    }
    opened.value = false
    resetting.value = false
    const target = router.currentRoute.value.query.redirect
    const safe = typeof target === 'string' && /^\/(?![\\/])/.test(target)
      && target.startsWith('/admin/') === (role !== 'OWNER')
    await router.replace(safe ? target : role === 'OWNER' ? '/' : '/admin/dashboard')
  } finally {
    emit('switching', false)
    busy.value = false
  }
}

async function resetSpace() {
  if (!resetting.value) {
    resetting.value = true
    return
  }
  busy.value = true
  try {
    await resetDemo()
    emit('switching', true)
    await nextTick()
    owner.logout()
    staff.logout()
    toast.info('已重置本次体验')
    window.location.replace('/login')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <aside class="demo" :class="{ 'demo-page': props.choose }" aria-label="演示空间">
    <button v-if="!choose" class="demo-toggle" type="button" :aria-expanded="opened" @click="opened = !opened">
      演示站 · 切换身份
    </button>
    <section v-if="choose || opened" class="demo-picker">
      <h2>选择体验身份</h2>
      <p>四个身份共用本次体验数据。请填写虚构资料，院区地址仅供演示。</p>
      <label v-if="clinics.length > 1" class="demo-clinic">医生和前台所在院区
        <select v-model="clinicId">
          <option v-for="clinic in clinics" :key="clinic.id" :value="clinic.id">{{ clinic.name }}</option>
        </select>
      </label>
      <button v-for="[role, label, hint] in roles" :key="role" type="button" :disabled="busy" @click="enter(role)">
        <strong>{{ label }}</strong><span>{{ hint }}</span>
      </button>
      <p>闲置两小时后失效，最长保留一天。</p>
      <button class="demo-reset" type="button" :disabled="busy" @click="resetSpace">
        {{ resetting ? '确认清空本次体验数据' : '重置体验' }}
      </button>
      <button v-if="resetting" type="button" @click="resetting = false">保留数据</button>
    </section>
  </aside>
</template>

<style scoped>
.demo { position: fixed; bottom: 72px; right: 16px; z-index: 1800; display: flex; flex-direction: column-reverse; align-items: flex-end; gap: 8px; }
.demo-page { inset: 0; align-items: center; justify-content: center; background: var(--el-bg-color-page, #f4f8f7); }
.demo-picker { width: min(360px, calc(100vw - 32px)); padding: 24px; border-radius: 18px; background: white; box-shadow: 0 8px 40px #17382e24; max-height: 80dvh; overflow: auto; }
.demo-clinic { display: flex; align-items: center; justify-content: space-between; font-size: 13px; margin-bottom: 8px; }
.demo-clinic select { padding: 6px; border: 1px solid #dae5e2; border-radius: 8px; background: white; color: inherit; }
.demo-picker h2 { font-size: 22px; margin: 0; }
.demo-picker p { margin: 10px 0 16px; color: #526362; font-size: 14px; line-height: 1.6; }
.demo button { border: 1px solid #dae5e2; background: white; color: #173b36; font: inherit; cursor: pointer; border-radius: 12px; padding: 10px 14px; }
.demo .demo-toggle { background: #155d50; color: white; font-size: 13px; border-radius: 24px; }
.demo-picker button { width: 100%; text-align: left; margin: 4px 0; }
.demo-picker span { display: block; font-size: 13px; color: #526362; margin-top: 4px; }
.demo-picker button:hover { border-color: #277966; background: #f1faf6; }
.demo-picker .demo-reset { font-size: 13px; text-align: center; }
</style>
