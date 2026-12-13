<script setup lang="ts">
import { useSafeBack } from '@/composables/useSafeBack'
import EmptyState from '@/components/EmptyState.vue'
import LoadFailure from '@/components/LoadFailure.vue'
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import type { DoctorVo, ReviewVo, ScheduleVo } from '@/api/types'
import { doctorDetail, doctorReviews, doctorSchedules } from '@/api/user'
import { useUserStore } from '@/stores/client'
import { PERIOD, text } from '@/utils/dict'
import { clinicAddress, dayLabel, money, toDate } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import type { DateSlotGroup } from '@/domain/schedule'
import { useDoctorSchedules } from '@/composables/useDoctorSchedules'
import { clinicMap, clinics, distanceLabel, listClinics, locate } from '@/composables/nearby'
import ImageGallery from '@/components/ImageGallery.vue'
import StatusChip from '@/components/StatusChip.vue'


const route = useRoute()
const router = useRouter()
const store = useUserStore()
const id = Number(route.params.id)

const doctor = ref<DoctorVo | null>(null)
const online = route.query.serviceMode === 'ONLINE'
const clinic = computed(() => clinics.value.find(c => c.id === doctor.value?.clinicId))
if (!online) onMounted(() => {
  locate()
  void listClinics().catch(() => undefined)
})
const loader = createViewLoader(true)
const phase = computed(() =>
  resolveViewPhase({
    loading: loader.loading.value,
    loadedOnce: loader.loadedOnce.value,
    failed: loader.failed.value,
    hasData: Boolean(doctor.value)
  })
)
const back = useSafeBack('/doctors')
const reviewHeading = ref<HTMLElement>()
const reviewLoading = ref(false)
let reviewRequest = 0
const reviewsFailed = ref(false)
const slots = ref<ScheduleVo[]>([])
const reviews = ref<ReviewVo[]>([])
const reviewTotal = ref(0)
const reviewPage = ref(1)
const days = ref(route.query.date ? 30 : 7)

const { groupedDays: grouped, isBookable: bookable, isEnded } = useDoctorSchedules(slots, { doctorStatus: computed(() => doctor.value?.status) })
const specialty = computed(() =>
  (doctor.value?.specialty || '').split(',').map((s) => s.trim()).filter(Boolean)
)

function dayRemain(g: DateSlotGroup<ScheduleVo>): number {
  return g.list.reduce((n, s) => n + (bookable(s) ? (s.remainNum ?? 0) : 0), 0)
}

const selectedDate = ref(typeof route.query.date === 'string' ? route.query.date : '')
const currentDay = computed(() => grouped.value.find((g) => g.date === selectedDate.value) || null)

function firstBookable(list?: readonly ScheduleVo[]): ScheduleVo | null {
  return (list || []).find(s => bookable(s) && (!route.query.period || s.period === Number(route.query.period))) || null
}
const nextSlot = computed(() => {
  const list = currentDay.value?.list
  if (!route.query.scheduleId || selectedDate.value !== route.query.date) return firstBookable(list)
  return list?.find(s => s.id === Number(route.query.scheduleId) && bookable(s)) ?? null
})


function dayHasBookable(g: DateSlotGroup<ScheduleVo>): boolean {
  return g.list.some(bookable)
}

function slotState(s: ScheduleVo): string {
  if (s.doctorAvailable === false) return '医生停诊'
  if (s.status !== 1) return '已停诊'
  if (isEnded(s)) return '已结束'
  if ((s.remainNum ?? 0) <= 0) return '约满'
  return `余 ${s.remainNum ?? 0} / ${s.totalNum ?? 0}`
}

function pickDate(): void {
  if (grouped.value.some((g) => g.date === selectedDate.value)) return
  if (route.query.scheduleId && route.query.date === selectedDate.value) return
  const first = grouped.value.find(dayHasBookable) || grouped.value[0]
  selectedDate.value = first?.date || ''
}

function visitPath(scheduleId?: number) {
  const { petId, referralId, serviceItemId } = route.query
  return router.resolve({ path: '/book/' + id, query: { scheduleId, petId, referralId, serviceItemId } }).fullPath
}

async function goBook(s: ScheduleVo) {
  if (!bookable(s)) return
  // 原因: 返回详情时按原排班重新核对余号，保留搜索和转诊条件。
  const path = route.path
  await router.replace({ query: { ...route.query, date: s.workDate, scheduleId: s.id } })
  if (route.path !== path) return
  if (!store.logged) ElMessage.info('请先登录后挂号')
  await router.push(visitPath(s.id))
}

const consultPath = computed(() => router.resolve({ path: '/consult/new/' + id, query: { petId: route.query.petId } }).fullPath)
const bookNextPath = computed(() => visitPath(nextSlot.value?.id))

function onCtaClick(
  event: MouseEvent,
  navigate: (e?: MouseEvent) => Promise<unknown>,
  tip: string,
  slot?: ScheduleVo | null
): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
  if (slot) {
    event.preventDefault()
    void goBook(slot)
    return
  }
  if (!store.logged) ElMessage.info(tip)
  void navigate(event)
}

async function loadReviews(): Promise<void> {
  const current = ++reviewRequest
  reviewLoading.value = true
  reviewsFailed.value = false
  try {
    const page = await doctorReviews(id, { pageNum: reviewPage.value, pageSize: 5 })
    if (current !== reviewRequest) return
    reviewHeading.value?.scrollIntoView({ block: 'start' })
    reviews.value = page.records
    reviewTotal.value = page.total
  } catch {
    if (current === reviewRequest) reviewsFailed.value = true
  } finally {
    if (current === reviewRequest) reviewLoading.value = false
  }
}

onMounted(() => {
  void load()
})

async function load(): Promise<void> {
  const res = await loader.run(async () => {
    const [d, s] = await Promise.all([doctorDetail(id), online ? [] : doctorSchedules(id, { days: days.value })])
    if (!d) return { d: null, s: s || [], rev: null, revFailed: false }
    try {
      const page = await doctorReviews(id, { pageNum: reviewPage.value, pageSize: 5 })
      return { d, s: s || [], rev: page, revFailed: false }
    } catch {
      return { d, s: s || [], rev: null, revFailed: true }
    }
  })
  if (!res) return
  doctor.value = res.d
  slots.value = res.s
  pickDate()
  reviewsFailed.value = res.revFailed
  if (res.rev) {
    reviews.value = res.rev.records
    reviewTotal.value = res.rev.total
  }
}

</script>

<template>
  <div class="pc-narrow has-cta doctor-detail" :aria-busy="loader.loading.value">
    <el-button link @click="back">← 返回</el-button>
    <LoadFailure v-if="phase === 'failed'" @retry="load" />
    <div v-else-if="phase === 'initial'" class="sk-detail" aria-hidden="true">
      <div class="pc-card sk-card sk-prof">
        <div class="sk-row">
          <el-skeleton-item variant="circle" class="sk sk-circle sk-ava-lg" />
          <div class="sk-stack sk-grow">
            <el-skeleton-item variant="h3" class="sk sk-line-lg sk-w-45" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-75" />
          </div>
        </div>
        <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-65" />
        <div class="sk-chips">
          <el-skeleton-item v-for="i in 3" :key="i" class="sk sk-pill sk-chip-w" />
        </div>
      </div>
      <el-skeleton-item variant="h3" class="sk sk-line-lg sk-w-35 sk-sec-gap" />
      <div class="pc-card sk-card">
        <div class="sk-dates">
          <el-skeleton-item v-for="i in 4" :key="i" class="sk sk-date-box" />
        </div>
        <div class="sk-slot-list">
          <el-skeleton-item v-for="i in 3" :key="i" class="sk sk-slot-box" />
        </div>
      </div>
      <el-skeleton-item variant="h3" class="sk sk-line-lg sk-w-25 sk-sec-gap" />
      <div class="sk-stack">
        <el-skeleton-item class="sk sk-line" />
        <el-skeleton-item class="sk sk-line sk-w-85" />
        <el-skeleton-item class="sk sk-line sk-w-65" />
      </div>
    </div>
    <template v-else-if="doctor">
      <section class="pc-card profile">
        <div class="profile-main">
          <el-avatar :size="76" :src="$imageUrl(doctor.avatar)" class="ava" alt="">{{ doctor.name?.[0] }}</el-avatar>
          <div class="who">
            <h1>
              {{ doctor.name }}
              <i v-if="doctor.onlineStatus === 1" class="dot">在线</i>
            </h1>
            <p class="cred">
              <span>{{ doctor.title }}</span>
              <span>{{ doctor.departmentName }}</span>
              <span>从业 {{ doctor.workYears || 0 }} 年</span>
            </p>
          </div>
        </div>
        <p class="rating">
          <span v-if="doctor.reviewCount" class="rate-group">
            <el-rate :model-value="Number(doctor.rating) || 0" disabled size="small" allow-half />
            <b>{{ Number(doctor.rating || 0).toFixed(1) }} 分</b>
          </span>
          <span class="pc-muted">{{ doctor.reviewCount ? doctor.reviewCount + ' 条评价' : '暂无评价' }}</span>
          <span class="pc-muted">累计接诊 {{ doctor.appointmentCount || 0 }} 次</span>
        </p>
        <div v-if="specialty.length" class="specialty">
          <span class="lab">擅长</span>
          <StatusChip v-for="t in specialty" :key="t" tone="plain">{{ t }}</StatusChip>
        </div>
      </section>

      <template v-if="!online">
      <p v-if="clinic" class="pc-muted">
        {{ clinic.name }} · {{ clinicAddress(clinic.address) }} {{ distanceLabel(clinic) }}
        <el-link :href="clinicMap(clinic)" target="_blank" rel="noopener noreferrer">查看地图</el-link>
      </p>
      <div class="sec">
        <h2>近期号源</h2>
        <el-select v-model="days" aria-label="排班日期范围" class="day-range" @change="load">
          <el-option v-for="n in [7, 14, 30]" :key="n" :value="n" :label="'未来 ' + n + ' 天'" />
        </el-select>
      </div>
      <div class="sched pc-card">
        <template v-if="grouped.length">
          <p v-if="route.query.scheduleId && !slots.some(s => s.id === Number(route.query.scheduleId) && bookable(s))" role="status">
            原时段已不可预约，请重新选择。
          </p>
          <div class="date-strip pc-date-strip" role="group" aria-label="选择就诊日期">
            <el-button v-for="g in grouped" :key="g.date" class="date-option pc-date-option pc-control"
                    :class="{ on: selectedDate === g.date }" :aria-pressed="selectedDate === g.date"
                    @click="selectedDate = g.date">
              <b>{{ dayLabel(g.date).split(' ').at(-1) }}</b>
              <span class="dt">{{ toDate(g.date).slice(5).replace('-', '/') }}</span>
              <span class="date-state">{{ dayHasBookable(g) ? `余 ${dayRemain(g)}` : '暂无号源' }}</span>
            </el-button>
          </div>
          <Transition name="day-switch" mode="out-in">
            <div v-if="currentDay" :key="selectedDate" class="slots" role="group"
                 :aria-label="`${toDate(selectedDate)} 就诊时段`">
              <el-button v-for="s in currentDay.list" :key="s.id" class="slot pc-control"
                      :class="{ off: !bookable(s), next: nextSlot?.id === s.id }" :disabled="!bookable(s)"
                      :aria-label="`${text(PERIOD, s.period)} ${s.startTime?.slice(0, 5)} 至 ${s.endTime?.slice(0, 5)}，${slotState(s)}`"
                      @click="goBook(s)">
                <span class="pd">{{ text(PERIOD, s.period) }}</span>
                <span class="tm">{{ s.startTime?.slice(0, 5) }}–{{ s.endTime?.slice(0, 5) }}</span>
                <span class="rm">{{ slotState(s) }}<span v-if="bookable(s)" aria-hidden="true"> ›</span></span>
              </el-button>
            </div>
          </Transition>
        </template>
        <EmptyState v-else description="近期暂无可预约时段" />
      </div>
      </template>

      <div class="sec">
        <h2>医生简介</h2>
      </div>
      <p class="intro">{{ doctor.introduction || '这位医生还没有填写简介。' }}</p>

      <div class="sec">
        <h2 ref="reviewHeading">就诊评价</h2>
        <span v-if="reviewTotal && doctor.reviewCount" class="pc-muted">{{ Number(doctor.rating || 0).toFixed(1) }} · {{ reviewTotal }} 条</span>
      </div>
      <div class="revs" :aria-busy="reviewLoading" :class="{ 'pc-refreshing': reviewLoading }">
        <article v-for="r in reviews" :key="r.id" class="rev">
          <div class="rev-h">
            <el-avatar :size="32" :src="$imageUrl(r.userAvatar)" alt="">{{ r.userNickname?.[0] }}</el-avatar>
            <div class="rev-who">
              <div class="rev-name">
                <b>{{ r.userNickname }}</b>
                <el-rate :model-value="r.rating ?? 0" disabled size="small" class="stars" />
              </div>
              <span class="when">{{ toDate(r.createTime) }}</span>
            </div>
          </div>
          <p v-if="r.attitudeScore || r.effectScore" class="rev-meta">
            <template v-if="r.attitudeScore">服务态度 <b>{{ Number(r.attitudeScore).toFixed(1) }}</b></template>
            <template v-if="r.attitudeScore && r.effectScore"> · </template>
            <template v-if="r.effectScore">诊疗效果 <b>{{ Number(r.effectScore).toFixed(1) }}</b></template>
          </p>
          <p class="body">{{ r.content || '该用户没有填写评价内容' }}</p>
          <ImageGallery class="pics" :urls="r.images" :size="64" label="就诊评价附图" />
          <p v-if="r.reply" class="reply"><b>医生回复</b>{{ r.reply }}</p>
        </article>
        <LoadFailure v-if="reviewsFailed" @retry="loadReviews" />
        <div v-if="!reviewsFailed && !reviews.length" class="pc-empty">还没有评价</div>
        <el-pagination v-if="reviewTotal > 5" v-model:current-page="reviewPage" :page-size="5"
                       :total="reviewTotal" layout="prev, pager, next" background small
                       class="pager" @current-change="loadReviews" />
      </div>

      <div class="cta-bar pc-cta-bar">
        <p v-if="!online" class="fee">
          <span>到院问诊费</span>
          <b>{{ money(doctor.consultationFee) }}</b>
        </p>
        <span v-if="doctor.status !== 1" role="status">医生已停诊</span>
        <router-link v-else :to="consultPath" custom v-slot="{ href, navigate }">
          <el-button tag="a" :href="href" size="large" class="consult" @click="onCtaClick($event, navigate, '请先登录后发起图文问诊')">图文问诊 免费</el-button>
        </router-link>
        <router-link v-if="!online && doctor.status === 1" :to="bookNextPath" custom v-slot="{ href, navigate }">
          <el-button tag="a" :href="href" size="large" type="primary" class="go" @click="onCtaClick($event, navigate, '请先登录后挂号', nextSlot)">立即挂号</el-button>
        </router-link>
      </div>
    </template>
    <EmptyState v-else-if="phase === 'empty'" description="暂无医生信息" />
  </div>
</template>

<style scoped>
.day-range { width: 126px; }
.doctor-detail { padding: 20px var(--page-margin) calc(var(--cta-bar-height) + 24px); }

/* —— 医生身份：头像、姓名和评分沿同一条左对齐基线，比居中的模板式资料卡好扫 —— */
.profile { padding: 20px; }
.profile-main { display: flex; align-items: center; gap: 16px; }
.profile-main .ava { flex-shrink: 0; font-size: 28px; }
.who { flex: 1; min-width: 0; }
.who h1 {
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
  margin: 0; font-size: 22px; font-weight: 700; line-height: 1.3; overflow-wrap: anywhere;
}
.dot {
  font-style: normal; font-size: 13px; font-weight: 500; line-height: 1.4;
  padding: 2px 8px; border-radius: var(--radius-full);
  background: var(--color-success-soft); color: var(--color-success);
}
/* 靠间距分开三项资质：句点分隔在窄屏换行时会落到行首 */
.cred {
  display: flex; flex-wrap: wrap; gap: 2px 14px;
  margin: 6px 0 0; color: var(--color-muted); font-size: var(--font-label); line-height: 1.6;
}
.cred span { overflow-wrap: anywhere; }

.rating { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; margin: 10px 0 0; font-size: var(--font-label); }
.rating .pc-muted { font-size: var(--font-meta); }
.rate-group { display: inline-flex; align-items: center; gap: 6px; }
.rating b { font-size: 15px; font-weight: 600; }
.rating :deep(.el-rate) { height: auto; }

.specialty {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
  margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--color-hairline-soft);
}
.specialty .lab { font-size: var(--font-label); color: var(--color-muted); }

/* —— 区块标题：与首页的 A 方向一致，19px 靠字号分层，不再加装饰条 —— */
.sec {
  display: flex; align-items: baseline; justify-content: space-between;
  gap: 8px 12px; flex-wrap: wrap; margin: 24px 0 12px;
}
.sec h2 { margin: 0; font-size: 19px; font-weight: 700; line-height: 1.4; }
.sec .pc-muted { font-weight: 400; }
.intro {
  margin: 0; color: var(--color-body); font-size: var(--font-reading); line-height: var(--line-reading);
  white-space: pre-wrap; overflow-wrap: anywhere; text-wrap: pretty;
}

/* —— 号源：日期条与挂号页同一语法，避免把七天铺成七段。
   外壳与选中态走公共 .pc-date-strip / .pc-date-option，这里只留本页的间距 —— */
.sched { padding: 12px 16px 14px; }
.date-strip {
  overflow-x: auto; padding: 2px 2px 8px; margin: 0 -2px 8px;
}
.date-option {
  flex: 0 0 78px;
  padding: 8px 6px;
}

.slots { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
.slot {
  display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; align-items: center; gap: 10px;
  min-height: 52px; padding: 8px 12px; text-align: left; font: inherit;
  border: 1px solid var(--color-hairline); border-radius: var(--radius-sm);
  background: var(--color-canvas); cursor: pointer;
  transition: border-color .18s var(--ease), background-color .18s var(--ease);
}
.slot .pd { font-size: var(--font-label); font-weight: 600; }
.slot .tm { font-size: var(--font-meta); color: var(--color-muted); font-variant-numeric: tabular-nums; }
.slot .rm { font-size: var(--font-meta); color: var(--color-body); white-space: nowrap; }
/* 不可约的时段不用虚线自创编码：实线 + 浅底 + 状态文字，和挂号页一致 */
.slot.off { cursor: not-allowed; background: var(--color-surface-soft); }
.slot.off .pd, .slot.off .tm, .slot.off .rm { color: var(--color-muted); }
/* 最近可约的一条描 ink：底部「立即挂号」点下去带的就是这个号 */
.slot.next { border-color: var(--color-ink); box-shadow: inset 0 0 0 1px var(--color-ink); }
.slot.next .rm { color: var(--color-ink); font-weight: 600; }
@media (hover: hover) and (pointer: fine) {
  .slot:not(.off):hover { border-color: var(--color-border-strong); background: var(--color-surface-soft); }
}
.day-switch-enter-active, .day-switch-leave-active { transition: opacity .12s var(--ease), transform .12s var(--ease); }
.day-switch-enter-from, .day-switch-leave-to { opacity: 0; transform: translateY(3px); }

/* —— 评价：直接排在画布上，靠分隔线分组，不再套一层大卡片 —— */
.revs { display: flex; flex-direction: column; }
.rev { padding: 16px 0; border-bottom: 1px solid var(--color-hairline-soft); }
.rev:first-child { padding-top: 4px; }
.rev:last-of-type { border-bottom: none; }
.rev-h { display: flex; align-items: center; gap: 10px; }
.rev-h .el-avatar { flex-shrink: 0; }
.rev-who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.rev-name { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; min-width: 0; }
.rev-name b { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.when { font-size: var(--font-meta); color: var(--color-muted); }
.stars { flex-shrink: 0; }
.rev-meta { margin: 8px 0 0; font-size: var(--font-meta); color: var(--color-muted); }
.rev-meta b { color: var(--color-ink); font-weight: 600; }
.body { margin: 8px 0 0; font-size: var(--font-reading); line-height: var(--line-reading); color: var(--color-body); overflow-wrap: anywhere; }
.pics { margin-top: 8px; }
.reply {
  margin: 10px 0 0; padding: 10px 12px; border-radius: var(--radius-sm);
  background: var(--color-canvas); border: 1px solid var(--color-hairline-soft);
  color: var(--color-body);
  font-size: var(--font-label); line-height: 1.65; overflow-wrap: anywhere;
}
.reply b { margin-right: 6px; font-weight: 600; color: var(--color-ink); }
.pager { justify-content: center; margin-top: 12px; }

/* sticky CTA 条要坐在 tab bar 之上，不是屏幕底部；
   照抄 Airbnb 的自贴底会把「立即挂号」压在 tab bar 后面，全面屏还会被 home indicator 再吃掉一截。
   位置、宽度上限与白底投影走公共 .pc-cta-bar，这里只留高度与内部排布。 */
.cta-bar {
  height: var(--cta-bar-height);
  /* 和正文的 20px 页边距共线：按钮右缘与卡片右缘对齐 */
  display: flex; align-items: center; gap: 10px; padding: 0 20px;
}
.fee { display: flex; flex-direction: column; line-height: 1.25; margin: 0 auto 0 0; min-width: 0; }
.fee span { font-size: var(--font-meta); color: var(--color-muted); white-space: nowrap; }
.fee b { font-size: 18px; font-weight: 700; color: var(--color-ink); white-space: nowrap; font-variant-numeric: tabular-nums; }
.cta-bar .el-button { margin: 0; }
/* 次按钮回到中性描边：Element 默认的 #dcdfe6 偏蓝，和卡片的纯灰 hairline 不是一套 */
.cta-bar .consult {
  flex: 0 0 auto;
  --el-button-border-color: var(--color-hairline);
  --el-button-hover-border-color: var(--color-border-strong);
  --el-button-text-color: var(--color-ink);
  --el-button-hover-text-color: var(--color-ink);
  --el-button-hover-bg-color: var(--color-surface-soft);
  padding-inline: 12px;
}
.cta-bar .go { flex: 1 1 0; min-width: 0; }

/* 320px 一档：操作条压回单行，资料卡与日期条收紧，
   让首屏能完整看到第一条时段 */
@media (max-width: 359px) {
  .doctor-detail { padding: 16px 16px calc(var(--cta-bar-height) + 24px); --cta-bar-height: 72px; }
  .profile { padding: 12px 14px; }
  .profile-main { gap: 12px; }
  .profile-main .ava { --el-avatar-size: 56px; }
  .who h1 { font-size: 20px; }
  .rating { margin-top: 8px; }
  .specialty { margin-top: 10px; padding-top: 10px; gap: 6px; }
  .specialty :deep(.chip) { padding-inline: 7px; }
  .sec { margin: 20px 0 10px; }
  .sched { padding: 10px 12px 12px; }
  .date-strip { margin-bottom: 6px; padding-bottom: 6px; }
  .date-option { padding: 5px 6px; }
  .cta-bar { flex-wrap: nowrap; gap: 6px; height: var(--cta-bar-height); padding: 8px 16px; }
  .fee { flex-shrink: 0; }
  .fee span { font-size: 12px; }
  .cta-bar .consult, .cta-bar .go { flex: 1 1 0; padding-inline: 8px; }
}

/* 200% 放大阅读（390px 设备上约 195px 可用宽）：头像与姓名改上下排，
   操作条改单列网格，否则按钮并排会把文字压扁、姓名一字一行 */
@media (max-width: 279px) {
  .profile-main { flex-wrap: wrap; }
  .who { flex-basis: 100%; }
  .rating { flex-direction: column; align-items: flex-start; gap: 4px; }
  .rate-group { flex-wrap: wrap; }
  .doctor-detail { --cta-bar-height: 148px; }
  .cta-bar {
    display: grid; grid-template-columns: minmax(0, 1fr);
    align-content: center; gap: 8px;
  }
  .fee { flex-direction: row; align-items: baseline; gap: 6px; width: 100%; margin: 0; }
  .cta-bar .consult, .cta-bar .go { width: 100%; min-width: 0; }
}

@media (min-width: 560px) {
  .date-strip { overflow-x: visible; }
  .date-option { flex: 1 1 0; min-width: 0; }
  .slots { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .slot { display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 4px; min-height: 84px; padding: 12px 14px; }
}

/* 宽屏资料卡改成左右两栏：身份在左，评分与擅长在右，别让右半边空着 */
@media (min-width: 640px) {
  .profile {
    display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    column-gap: 32px; align-items: start; padding: 24px;
  }
  .profile-main { grid-column: 1; grid-row: 1; }
  .rating { grid-column: 1; grid-row: 2; }
  .specialty {
    grid-column: 2; grid-row: 1 / span 2;
    align-content: flex-start;
    margin: 0; padding: 0 0 0 32px; border-top: 0; border-left: 1px solid var(--color-hairline-soft);
  }
}

@media (prefers-reduced-motion: reduce) {
  .date-option, .slot, .day-switch-enter-active, .day-switch-leave-active { transition: none; }
}
.sk-detail { display: flex; flex-direction: column; gap: 12px; min-height: 540px; }
.sk-prof { padding: 20px; }
.sk-ava-lg { width: 76px; height: 76px; }
.sk-grow { flex: 1; min-width: 0; }
.sk-chips { display: flex; gap: 8px; padding-top: 12px; border-top: 1px solid var(--color-hairline-soft); }
.sk-chip-w { width: 72px; }
.sk-sec-gap { margin-top: 12px; }
.sk-dates { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.sk-date-box { height: 72px; border-radius: var(--radius-sm); }
.sk-slot-list { display: grid; gap: 6px; }
.sk-slot-box { height: 52px; border-radius: var(--radius-sm); }
@media (min-width: 560px) {
  .sk-slot-list { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .sk-slot-box { height: 84px; }
}
</style>
