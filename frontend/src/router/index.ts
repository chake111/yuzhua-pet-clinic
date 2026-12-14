import { nextTick } from 'vue'
import { currentDemo, demoRole } from '@/utils/demoPreset'
import { createRouter, createWebHistory, START_LOCATION, type RouteRecordRaw } from 'vue-router'
import { BRAND } from '@/brand.ts'
import { useAdminStore } from '@/stores/admin'
import { useUserStore } from '@/stores/client'
import { finishRouteProgress, handleRouteAfterEach, startRouteProgress } from '@/utils/routeProgress'
import type { Schema } from '@/api/types'

declare module 'vue-router' {
  interface RouteMeta {
    auth?: boolean
    admin?: boolean
    roles?: Schema<'UserRole'>[]
    title?: string
  }
}

const routes: RouteRecordRaw[] = [
  { path: '/login', name: 'login', component: () => import('@/views/client/Login.vue'), meta: { title: '用户登录' } },
  { path: '/register', name: 'register', component: () => import('@/views/client/Register.vue'), meta: { title: '用户注册' } },
  {
    path: '/',
    component: () => import('@/layouts/ClientLayout.vue'),
    children: [
      { path: '', name: 'home', component: () => import('@/views/client/Home.vue'), meta: { title: '' } },
      { path: 'doctors', name: 'doctors', component: () => import('@/views/client/DoctorList.vue'), meta: { title: '找医生' } },
      { path: 'doctor/:id', name: 'doctor', component: () => import('@/views/client/DoctorDetail.vue'), meta: { title: '医生详情' } },
      { path: 'book/:doctorId', name: 'book', component: () => import('@/views/client/Booking.vue'), meta: { auth: true, title: '预约挂号' } },
      { path: 'notices', name: 'notices', component: () => import('@/views/client/NoticeList.vue'), meta: { title: '医院公告' } },
      { path: 'notice/:id', name: 'notice', component: () => import('@/views/client/NoticeDetail.vue'), meta: { title: '公告详情' } },
      { path: 'order/:id', name: 'order', component: () => import('@/views/client/OrderDetail.vue'), meta: { auth: true, title: '预约详情' } },
      { path: 'consult', name: 'consult', component: () => import('@/views/client/ConsultList.vue'), meta: { auth: true, title: '在线问诊' } },
      { path: 'consult/new/:doctorId', name: 'consultNew', component: () => import('@/views/client/NewConsult.vue'), meta: { auth: true, title: '发起问诊' } },
      { path: 'consult/:id', name: 'consultRoom', component: () => import('@/views/client/ConsultRoom.vue'), meta: { auth: true, title: '问诊会话' } },
      { path: 'record/:id', name: 'record', component: () => import('@/views/client/RecordDetail.vue'), meta: { auth: true, title: '病历详情' } },
      { path: 'review/:orderId', name: 'review', component: () => import('@/views/client/ReviewForm.vue'), meta: { auth: true, title: '就诊评价' } },
      {
        path: 'me',
        component: () => import('@/views/client/Mine.vue'),
        meta: { auth: true },
        children: [
          { path: '', redirect: '/me/orders' },
          { path: 'orders', name: 'my-orders', component: () => import('@/views/client/MyOrders.vue'), meta: { title: '我的预约' } },
          { path: 'pets', name: 'my-pets', component: () => import('@/views/client/MyPets.vue'), meta: { title: '我的宠物' } },
          { path: 'records', name: 'my-records', component: () => import('@/views/client/MyRecords.vue'), meta: { title: '我的病历' } },
          { path: 'profile', name: 'my-profile', component: () => import('@/views/client/MyProfile.vue'), meta: { title: '个人资料' } }
        ]
      }
    ]
  },

  { path: '/doctor/login', name: 'doctor-login', component: () => import('@/views/admin/Login.vue'), meta: { title: '医生工作台登录' } },
  { path: '/admin/login', name: 'admin-login', component: () => import('@/views/admin/Login.vue'), meta: { title: '院务管理登录' } },
  {
    path: '/admin',
    component: () => import('@/layouts/AdminLayout.vue'),
    meta: { admin: true },
    children: [
      { path: '', redirect: '/admin/dashboard' },
      { path: 'dashboard', name: 'admin-dashboard', component: () => import('@/views/admin/Dashboard.vue'), meta: { title: '数据概览' } },
      { path: 'appointments', name: 'admin-appointments', component: () => import('@/views/admin/Appointments.vue'), meta: { title: '预约管理' } },
      { path: 'appointment/:id', name: 'admin-appointment', component: () => import('@/views/admin/AppointmentDetail.vue'), meta: { title: '预约详情' } },
      { path: 'schedule', name: 'admin-schedule', component: () => import('@/views/admin/Schedules.vue'), meta: { roles: ['ADMIN'], title: '排班管理' } },
      { path: 'my-schedule', name: 'admin-my-schedule', component: () => import('@/views/admin/MySchedule.vue'), meta: { roles: ['DOCTOR'], title: '我的排班' } },
      { path: 'doctors', name: 'admin-doctors', component: () => import('@/views/admin/Doctors.vue'), meta: { roles: ['ADMIN'], title: '医生管理' } },
      { path: 'departments', name: 'admin-departments', component: () => import('@/views/admin/Departments.vue'), meta: { roles: ['ADMIN'], title: '科室管理' } },
      { path: 'users', name: 'admin-users', component: () => import('@/views/admin/Users.vue'), meta: { roles: ['ADMIN'], title: '用户管理' } },
      { path: 'pets', name: 'admin-pets', component: () => import('@/views/admin/Pets.vue'), meta: { roles: ['ADMIN'], title: '宠物管理' } },
      { path: 'records', name: 'admin-records', component: () => import('@/views/admin/Records.vue'), meta: { title: '病历管理' } },
      { path: 'record/:id', name: 'admin-record-detail', component: () => import('@/views/admin/RecordDetail.vue'), meta: { title: '病历详情' } },
      // 原因: 接诊工作台整页为临床动作，仅对医生开放入口；实际鉴权仍以后端为准
      { path: 'workbench/:orderId', name: 'admin-workbench', component: () => import('@/views/admin/Workbench.vue'), meta: { roles: ['DOCTOR'], title: '接诊工作台' } },
      { path: 'reviews', name: 'admin-reviews', component: () => import('@/views/admin/Reviews.vue'), meta: { title: '评价管理' } },
      { path: 'notices', name: 'admin-notices', component: () => import('@/views/admin/Notices.vue'), meta: { roles: ['ADMIN'], title: '公告管理' } },
      { path: 'consult-records', name: 'admin-consult-records', component: () => import('@/views/admin/ConsultRecords.vue'), meta: { roles: ['ADMIN'], title: '问诊记录' } },
      { path: 'consult', name: 'admin-consult', component: () => import('@/views/admin/ConsultList.vue'), meta: { roles: ['DOCTOR'], title: '问诊会话' } },
      { path: 'consult/:id', name: 'admin-consult-room', component: () => import('@/views/admin/ConsultRoom.vue'), meta: { roles: ['DOCTOR'], title: '问诊会话详情' } },
      { path: 'profile', name: 'admin-profile', component: () => import('@/views/admin/Profile.vue'), meta: { title: '账号设置' } }
    ]
  },

  { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@/views/NotFound.vue'), meta: { title: '页面未找到' } }
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 }
})

router.beforeEach((to) => {
  if (currentDemo() && to.name === 'my-profile') return '/me/orders'
  if (currentDemo() && to.name === 'admin-profile') return '/admin/dashboard'
  if (currentDemo() && (to.name === 'register' || (['login', 'doctor-login', 'admin-login'].includes(String(to.name)) && !demoRole(to.path, to.query.demo)))) {
    location.replace('/demo/')
    return false
  }
  return true
})

router.beforeEach((to) => {
  if (to.meta.admin) {
    const store = useAdminStore()
    if (!store.logged) return { path: '/admin/login', query: { redirect: to.fullPath } }
    if (store.isClinicAdmin && /^\/admin\/(record|consult)/.test(to.path)) return '/admin/appointments'
    const roles = to.meta.roles
    if (roles && (!store.role || !roles.includes(store.role))) {
      // 原因: 管理端角色不匹配或缺失时统一退回 /admin/dashboard（该页对受限角色开放，避免重定向环）
      return { path: '/admin/dashboard' }
    }
    return true
  }
  if (to.meta.auth && !useUserStore().logged) {
    return { path: '/login', query: { redirect: to.fullPath } }
  }
  return true
})

router.beforeEach((_to, from) => {
  if (from !== START_LOCATION) startRouteProgress()
})

// 原因: Element Plus 弹窗挂载在 body 上且登录/注册不在布局内，需挂 body 级作用域类覆盖全局样式
router.afterEach((to) => {
  const staff = to.path.startsWith('/admin') || to.name === 'doctor-login'
  document.body.classList.toggle('client-mode', !staff)
  document.body.classList.toggle('admin-mode', staff)
})

router.afterEach((to, from, failure) => {
  handleRouteAfterEach(failure)
  if (failure) return
  const title = to.meta.title
  document.title = title ? `${title} | ${BRAND.name}` : BRAND.title
  if (from !== START_LOCATION && to.path !== from.path && !to.hash) {
    void nextTick(() => {
      const target = document.getElementById('main-content')
      if (target instanceof HTMLElement) target.focus({ preventScroll: true })
    })
  }
})

router.onError(() => {
  finishRouteProgress()
})

export default router
