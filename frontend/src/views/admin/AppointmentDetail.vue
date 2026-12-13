<script setup lang="ts">
import EmptyState from '@/components/EmptyState.vue'
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import type { AppointmentVo, MedicalRecordVo } from '@/api/types'
import { ElMessageBox } from '@/utils/messageBox'
import ReferralSummary from '@/components/admin/ReferralSummary.vue'
import { accept, checkIn, appointmentDetail, cancel, finish, recordOfAppointment } from '@/api/admin'
import { useAdminStore } from '@/stores/admin'
import { APPT_STATUS, CANCEL_BY, CONSULT_TYPE, PAY_STATUS, PERIOD, tagType, text } from '@/utils/dict'
import { clinicAddress, money, toDate, toDateTime } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import ImageGallery from '@/components/ImageGallery.vue'
import StatusChip from '@/components/StatusChip.vue'
import LoadFailure from '@/components/LoadFailure.vue'

const route = useRoute()
const router = useRouter()
const store = useAdminStore()
const id = Number(route.params.id)
const row = ref<AppointmentVo | null>(null)
const record = ref<MedicalRecordVo | null>(null)
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({
  loading: loader.loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: row.value !== null
}))
// 原因: 允许从评价管理页进入并优先回退来源页；returnTo 仅采纳 /admin/appointments 或 /admin/reviews 白名单以防开放重定向，非法值回落预约列表
const returnTo = computed(() => typeof route.query.returnTo === 'string' && /^\/admin\/(?:appointments|reviews)(?:\?|$)/.test(route.query.returnTo) ? route.query.returnTo : '/admin/appointments')
const backLabel = computed(() => returnTo.value.startsWith('/admin/reviews') ? '返回评价管理' : '返回预约列表')

const images = computed(() => (row.value?.images || '').split(',').filter(Boolean))
const waiting = computed(() => row.value?.status === 0 && row.value?.payStatus === 1 && !row.value.handoverPending)
const canAccept = computed(() => store.isDoctor && waiting.value && !!row.value?.checkedInAt)
const canFinish = computed(() => store.isDoctor && row.value?.status === 1)

async function load(): Promise<void> {
  const res = await loader.run(async () => {
    const detail = await appointmentDetail(id)
    const rec = store.isClinicAdmin ? null : (await recordOfAppointment(id).catch(() => null)) || null
    return { detail, rec }
  })
  if (res === undefined) return
  row.value = res.detail
  record.value = res.rec
}

async function act(kind: 'checkIn' | 'accept' | 'finish' | 'cancel'): Promise<void> {
  if (kind === 'checkIn') {
    await checkIn(id)
    ElMessage.success('已报到')
  } else if (kind === 'accept') {
    await accept(id)
    ElMessage.success('已开始接诊')
    await router.push({ path: '/admin/workbench/' + id, query: { returnTo: returnTo.value } })
    return
  } else if (kind === 'finish') {
    await finish(id)
    ElMessage.success('本次就诊已完成')
  } else {
    const res = await ElMessageBox.prompt('已支付的预约取消后将发起原路退款，可在订单详情查看进度。', '取消预约单', {
      inputPlaceholder: '取消原因（选填）', confirmButtonText: '确认取消', cancelButtonText: '再想想'
    }).catch(() => null)
    if (!res) return
    await cancel(id, { reason: res.value || undefined })
    ElMessage.success('预约单已取消')
  }
  void load()
}

onMounted(() => { void load() })
</script>

<template>
  <div class="page">
    <article class="appointment-sheet" :aria-busy="loader.loading.value">
      <router-link :to="returnTo" custom v-slot="{ href, navigate }">
        <el-button tag="a" :href="href" text class="back-link" @click="navigate">← {{ backLabel }}</el-button>
      </router-link>
      <LoadFailure v-if="phase === 'failed'" @retry="load" />
      <div v-else-if="phase === 'initial'" class="sk-appt" aria-hidden="true">
        <div class="detail-heading">
          <div class="sk-stack sk-head-main">
            <el-skeleton-item class="sk sk-appt-title" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-45" />
          </div>
          <div class="line">
            <el-skeleton-item class="sk sk-pill sk-chip-lg" />
            <el-skeleton-item class="sk sk-pill sk-chip-lg" />
          </div>
        </div>
        <div class="visit-strip">
          <div v-for="i in 4" :key="i" class="sk-stack">
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-45" />
            <el-skeleton-item class="sk sk-line sk-w-85" />
          </div>
        </div>
        <div class="cols">
          <div v-for="i in 2" :key="i" class="pc-card sk-card">
            <el-skeleton-item class="sk sk-line sk-w-35" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-75" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-65" />
          </div>
        </div>
        <div class="pc-card sk-card">
          <el-skeleton-item class="sk sk-line sk-w-25" />
          <el-skeleton-item class="sk sk-line sk-w-85" />
          <el-skeleton-item class="sk sk-line sk-w-50" />
        </div>
      </div>
      <template v-else-if="row">
        <header class="detail-heading" :class="{ 'pc-refreshing': phase === 'refreshing' }">
          <div><h1>{{ row.petName || '宠物' }}的预约</h1><p class="pc-muted">预约单号 {{ row.orderNo }}</p></div>
          <div class="line">
            <StatusChip size="lg" :tone="tagType(APPT_STATUS, row.status)">{{ text(APPT_STATUS, row.status) }}</StatusChip>
            <StatusChip v-if="row.payStatus === 0 && row.refundStatus" size="lg">预约未生效</StatusChip>
            <StatusChip v-else size="lg" :tone="tagType(PAY_STATUS, row.payStatus)">{{ text(PAY_STATUS, row.payStatus) }}</StatusChip>
          </div>
        </header>
        <div class="visit-strip" :class="{ 'pc-refreshing': phase === 'refreshing' }">
          <div><span>就诊时间</span><b>{{ toDate(row.appointmentDate) }} · {{ text(PERIOD, row.period) }}</b><small>{{ row.startTime?.slice(0, 5) }}–{{ row.endTime?.slice(0, 5) }}</small></div>
          <div><span>接诊医生</span><b>{{ row.doctorName }} <small>{{ row.doctorTitle }}</small></b><small>{{ row.departmentName }}</small></div>
          <div><span>排队号</span><b>{{ row.queueNo ? row.queueNo + ' 号' : '—' }}</b><small>{{ text(CONSULT_TYPE, row.consultType) }}</small></div>
          <div><span>诊费</span><b>{{ money(row.amount) }}</b></div>
        </div>

        <div class="cols" :class="{ 'pc-refreshing': phase === 'refreshing' }">
          <section class="pc-card">
            <h2>预约记录</h2>
            <div v-if="row.clinicName" class="pc-kv"><span>预约院区</span><b>{{ row.clinicName }} · {{ clinicAddress(row.addressSnapshot || row.currentAddress) }}</b></div>
            <div v-if="row.serviceName" class="pc-kv"><span>预约服务</span><b>{{ row.serviceName }}</b></div>
            <div class="pc-kv"><span>预约创建时间</span><b>{{ toDateTime(row.createTime) }}</b></div>
            <div v-if="row.payTime" class="pc-kv"><span>支付时间</span><b>{{ toDateTime(row.payTime) }}</b></div>
            <div v-if="row.checkinOpenAt" class="pc-kv"><span>报到时段</span><b>{{ toDateTime(row.checkinOpenAt) }} 至 {{ toDateTime(row.checkinDeadline) }}</b></div>
            <div v-if="row.checkedInAt" class="pc-kv"><span>已报到</span><b>{{ toDateTime(row.checkedInAt) }}</b></div>
            <div v-if="row.refundStatus" class="pc-kv"><span>退款</span><b>{{ row.refundStatus === 'MANUAL' ? '需人工核实原渠道交易' : row.refundStatus === 'PENDING' ? '原路退款中' : '已处理' }}</b></div>
            <ReferralSummary v-if="store.isDoctor && row.status === 1" :appointment-id="id" />
            <div v-if="row.acceptTime" class="pc-kv"><span>接诊时间</span><b>{{ toDateTime(row.acceptTime) }}</b></div>
            <div v-if="row.finishTime" class="pc-kv"><span>完成时间</span><b>{{ toDateTime(row.finishTime) }}</b></div>
            <div v-if="row.cancelTime" class="pc-kv"><span>取消</span><b>{{ text(CANCEL_BY, row.cancelBy) }}   {{ toDateTime(row.cancelTime) }}</b></div>
            <div v-if="row.cancelReason" class="pc-kv"><span>取消原因</span><b>{{ row.cancelReason }}</b></div>
          </section>

          <section class="pc-card">
            <h2>宠物与主人</h2>
            <div class="pc-kv"><span>主人</span><b>{{ row.userNickname || '—' }}</b></div>
            <div class="pc-kv"><span>联系电话</span><b>{{ row.userPhone || '—' }}</b></div>
            <div class="pc-kv"><span>就诊宠物</span><b><el-avatar :size="28" shape="square" :src="$imageUrl(row.petAvatar)" class="pa">{{ row.petName?.[0] }}</el-avatar>{{ row.petName }}（{{ row.petSpecies }}   {{ row.petBreed || '品种未填' }}）</b></div>
          </section>
        </div>

        <section v-if="!store.isClinicAdmin" class="pc-card" :class="{ 'pc-refreshing': phase === 'refreshing' }">
          <h2>病情描述</h2>
          <p class="sym">{{ row.symptom || '未填写病情描述' }}</p>
          <ImageGallery v-if="images.length" class="pics" :urls="images" :size="88" label="病情描述附图" />
        </section>

        <section v-if="!store.isClinicAdmin" class="pc-card" :class="{ 'pc-refreshing': phase === 'refreshing' }">
          <div class="rec-h">
            <h2>病历 / 处方</h2>
            <router-link v-if="store.isDoctor && row.status !== 3" :to="`/admin/workbench/${id}`" custom v-slot="{ href, navigate }">
              <el-button tag="a" :href="href" link type="primary" @click="navigate">
                {{ record ? '修订病历' : '进入接诊工作台' }} →
              </el-button>
            </router-link>
          </div>
          <template v-if="record">
            <div class="pc-kv"><span>病历号</span><b>{{ record.recordNo }}</b></div>
            <div class="pc-kv"><span>诊断结论</span><b>{{ record.diagnosis || '—' }}</b></div>
            <div v-if="record.prescription" class="pc-kv"><span>处方</span><b>{{ record.prescription }}</b></div>
            <router-link :to="`/admin/record/${record.id}`" custom v-slot="{ href, navigate }">
              <el-button tag="a" :href="href" link type="primary" @click="navigate">查看完整病历</el-button>
            </router-link>
          </template>
          <p v-else class="pc-muted empty">暂无病历。</p>
        </section>

        <p v-if="row.handoverPending" role="status">本场已停诊，请联系前台在预约管理的「停诊处理」中完成交接。</p>
        <div v-if="(row.status === 0 && !row.handoverPending) || canFinish" class="ops foot">
          <div class="sp" />
          <el-button v-if="row.status === 0" type="danger" plain @click="act('cancel')">取消预约单</el-button>
          <el-button v-if="waiting && !row.checkedInAt" type="primary" @click="act('checkIn')">到院报到</el-button>
          <el-button v-if="canAccept" type="primary" @click="act('accept')">开始接诊</el-button>
          <el-button v-if="canFinish" @click="act('finish')">结束就诊</el-button>
        </div>
      </template>
      <EmptyState v-else description="暂无预约详情" />
    </article>
  </div>
</template>

<style scoped>
.appointment-sheet { width: 100%; max-width: 1120px; margin: 0 auto; padding: 24px 36px 0; border: 1px solid var(--color-hairline); background: var(--color-canvas); }
.sk-appt { padding-bottom: 24px; pointer-events: none; }
.sk-head-main { width: 260px; gap: 8px; }
.sk-appt-title { width: 180px; height: 28px; }
.sk-chip-lg { width: 72px; height: 28px; }
.back-link { padding-left: 0; color: var(--color-muted); }
.detail-heading { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 16px 0 24px; border-bottom: 2px solid var(--color-ink); }
.detail-heading h1 { font-size: 27px; line-height: 1.4; margin: 0 0 8px; overflow-wrap: anywhere; }
.detail-heading p { margin: 0; font-size: 13px; overflow-wrap: anywhere; }
.line { display: flex; flex-wrap: wrap; gap: 8px; flex-shrink: 0; }
.visit-strip { display: grid; grid-template-columns: 1.4fr 1.3fr .7fr .6fr; gap: 24px; padding: 24px 0; border-bottom: 1px solid var(--color-hairline); }
.visit-strip > div { display: flex; flex-direction: column; gap: 6px; min-width: 0; overflow-wrap: anywhere; }
.visit-strip span, .visit-strip small { color: var(--color-muted); font-size: 13px; line-height: 1.7; font-weight: 400; }
.visit-strip b { font-size: 17px; font-weight: 600; line-height: 1.6; }
.cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 32px; border-bottom: 1px solid var(--color-hairline-soft); }
.appointment-sheet .pc-card { min-width: 0; padding: 24px 0; border: 0; border-radius: 0; box-shadow: none; background: transparent; }
.appointment-sheet > .pc-card { border-bottom: 1px solid var(--color-hairline-soft); }
h2 { margin: 0 0 16px; font-size: 16px; }
.pc-kv { display: grid; grid-template-columns: 100px minmax(0, 1fr); gap: 16px; align-items: start; }
.pc-kv b { overflow-wrap: anywhere; white-space: pre-wrap; font-weight: 400; line-height: 1.8; font-size: 14px; text-align: left; }
.pc-kv > span { font-size: 13px; }
.pa { vertical-align: middle; margin-right: 8px; }
.sym { margin: 0; font-size: 16px; line-height: 1.8; white-space: pre-wrap; overflow-wrap: anywhere; }
.pics { margin-top: 16px; }
.rec-h { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; margin-bottom: 12px; }
.rec-h h2 { margin: 0; }
.empty { margin: 0; font-size: 14px; line-height: 1.7; }
.foot { position: sticky; bottom: 0; display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding: 16px 0 max(16px, env(safe-area-inset-bottom)); background: var(--color-canvas); border-top: 1px solid var(--color-hairline); z-index: 2; }
.foot .sp { flex: 1; }
.foot-note { font-size: 13px; color: var(--color-muted); }
.foot .el-button { margin: 0; min-height: 40px; }
/* 后台不挂 body.client-mode，实心主按钮的深浅必须在这里自己绑；
   色值走全局动作色令牌，与用户端同一组，hover 接受 #c71e40 的色相微调。 */
.appointment-sheet :deep(.el-button--primary) { --el-button-bg-color: var(--color-action); --el-button-border-color: var(--color-action); --el-button-hover-bg-color: var(--color-action-hover); --el-button-hover-border-color: var(--color-action-hover); }
@media (max-width: 1100px) {
  .appointment-sheet { padding: 20px 24px 0; }
  .visit-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .cols { gap: 24px; }
  .pc-kv { grid-template-columns: 80px minmax(0, 1fr); gap: 10px; }
}
@media (max-width: 760px) {
  .appointment-sheet { padding: 16px 16px 0; }
  .detail-heading { align-items: flex-start; flex-direction: column; padding-top: 12px; }
  .detail-heading h1 { font-size: 23px; }
  .cols { grid-template-columns: minmax(0, 1fr); gap: 0; }
  .cols > .pc-card { padding: 16px 0; }
  .cols > .pc-card + .pc-card { border-top: 1px solid var(--color-hairline-soft); }
  .visit-strip { gap: 20px 16px; }
  .visit-strip b { font-size: 15px; }
  .foot-note { width: 100%; }
  .foot .sp { display: none; }
  .foot .el-button { flex: 1; }
}
</style>
