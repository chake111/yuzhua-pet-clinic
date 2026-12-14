<script setup lang="ts">
import { confirmation } from '@/utils/confirmation'
import { usePetDraft } from '@/composables/usePetDraft'
import { useBookingRecovery } from '@/composables/useBookingRecovery'
import { clinics, confirmClinicDistance, distanceLabel, listClinics, listServices, locate, mode, type ServiceItem } from '@/composables/nearby'
import { useUserStore } from '@/stores/client'
import EmptyState from '@/components/EmptyState.vue'
import LoadFailure from '@/components/LoadFailure.vue'
import { computed, nextTick, onMounted, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft } from '@element-plus/icons-vue'
import PaymentTicket from '@/views/client/components/PaymentTicket.vue'
import type { AppointmentVo, DoctorVo, PetVo, ScheduleVo } from '@/api/types'
import {
  doctorDetail, doctorSchedules, pets
} from '@/api/user'
import { PERIOD, text } from '@/utils/dict'
import { parseClinicTimestamp } from '@/utils/clinicTime'
import { clinicAddress, dayLabel, money, toDate, toDateTime } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import { localNow, type DateSlotGroup } from '@/domain/schedule'
import { useDoctorSchedules } from '@/composables/useDoctorSchedules'
import ImageUpload from '@/components/ImageUpload.vue'
import PetForm from '@/views/client/components/PetForm.vue'
import PetPicker, { pickAfterLoad } from '@/components/PetPicker.vue'

type ErrorField = 'scheduleId' | 'petId' | 'symptom'

const route = useRoute()
const router = useRouter()
const doctorId = Number(route.params.doctorId)
const doctor = ref<DoctorVo | null>(null)
const slotList = ref<ScheduleVo[]>([])
const myPets = ref<PetVo[]>([])
const loader = createViewLoader(true)
const phase = computed(() =>
  resolveViewPhase({
    loading: loader.loading.value,
    loadedOnce: loader.loadedOnce.value,
    failed: loader.failed.value,
    hasData: Boolean(doctor.value)
  })
)
const petsFailed = ref(false)
const busy = ref(false)

const petOpen = ref(false)
const payOpen = ref(false)
const paidOrder = ref<AppointmentVo | null>(null)
const account = useUserStore().userId
const { pending, order: recovered, checking, notice, lookup, send, retry, cancel, another } =
  useBookingRecovery(account, vo => {
    draft.saved()
    draft.suspend()
    paidOrder.value = vo
    payOpen.value = true
  })
const catalogReady = ref(false)
const clinic = computed(() => catalogReady.value
  ? clinics.value.find(c => c.id === (picked.value?.clinicId ?? doctor.value?.clinicId) && c.status === 1)
  : undefined)
async function loadClinics() {
  catalogReady.value = false
  try {
    await listClinics()
    catalogReady.value = true
  } catch {
    errors.scheduleId = '院区地址加载失败，请重试或换近院'
  }
}
const serviceItems = ref<ServiceItem[]>([])
const serviceItemId = Number(route.query.serviceItemId) || undefined
const serviceName = computed(() => serviceItems.value.find(item => item.id === serviceItemId)?.name)
const referralId = computed(() => Number(route.query.referralId) || undefined)
const referralPet = computed(() => Number(route.query.petId) || undefined)
const changed = ref('')
const days = ref(route.query.scheduleId ? 30 : 7)
const slotsBusy = ref(false)
let slotVersion = 0
const selectedDate = ref('')
const errors = reactive<Record<ErrorField, string>>({ scheduleId: '', petId: '', symptom: '' })
const petSection = ref<HTMLElement | null>(null)
const scheduleSection = ref<HTMLElement | null>(null)
const symptomSection = ref<HTMLElement | null>(null)
const ctaBar = ref<HTMLElement | null>(null)
const ctaHeight = ref(112)
let ctaObserver: ResizeObserver | null = null

const form = reactive<{ petId: number | null; scheduleId: number | null; symptom: string; images: string }>({
  petId: Number(route.query.petId) || null,
  scheduleId: typeof route.query.scheduleId === 'string' && route.query.scheduleId ? Number(route.query.scheduleId) : null,
  symptom: '',
  images: ''
})

const uploadPending = ref(false)
const { draft, shareHistory, shareSummary } = usePetDraft(form, 'book:' + doctorId, account)
const doctorStatus = computed(() => doctor.value ? (doctor.value.status ?? 0) : 1)
const { groupedDays: grouped, nowTick, isBookable: bookable, isEnded } = useDoctorSchedules(slotList, { doctorStatus })

const picked = computed(() => slotList.value.find((s) => s.id === form.scheduleId) || null)
const pickedPet = computed(() => myPets.value.find((p) => p.id === form.petId) || null)
const currentDay = computed(() => grouped.value.find((g) => g.date === selectedDate.value))
const amount = computed(() => picked.value ? picked.value.consultationFee : doctor.value?.consultationFee)
const addressReady = computed(() => clinic.value?.address?.trim() &&
  (!picked.value?.clinicAddress || picked.value.clinicAddress === clinic.value.address))
const deadlineHint = computed(() => {
  const deadline = picked.value?.checkinDeadline
  if (!deadline) return ''
  const now = parseClinicTimestamp(nowTick.value.date + 'T' + nowTick.value.hhmm + ':00')
  const minutes = Math.ceil((parseClinicTimestamp(deadline) - now) / 60000)
  const remaining = minutes > 0 && minutes < 1440 ? '，约剩 ' + minutes + ' 分钟' : ''
  return '报到截止 ' + toDateTime(deadline) + remaining + '。'
})

const slotLabel = computed(() => picked.value
  ? `${toDate(picked.value.workDate).slice(5).replace('-', '/')} ${text(PERIOD, picked.value.period)} ${picked.value.startTime?.slice(0, 5) ?? ''}–${picked.value.endTime?.slice(0, 5) ?? ''}`
  : '')


const dayRemain = (g: DateSlotGroup<ScheduleVo>): number =>
  g.list.filter(bookable).reduce((sum, s) => sum + (s.remainNum ?? 0), 0)

const hasBookable = computed(() => grouped.value.some((g) => g.list.some(bookable)))

const nextHint = computed(() => {
  // 原因: 停诊原因已在医生卡片下方展示，底栏仅显示结果文案避免重复提示
  if (doctor.value?.status !== 1) return '暂不可挂号'
  if (!grouped.value.length) return '该医生近 7 天暂无排班'
  if (!hasBookable.value) return '近期号源已约满，换个日期或医生'
  if (!picked.value) return '请选择就诊时段'
  if (!pickedPet.value) return `${slotLabel.value} · 请选择宠物`
  return `${pickedPet.value.name ?? ''} · ${slotLabel.value}`
})

function selectDate(date: string): void {
  selectedDate.value = date
  if (picked.value?.workDate !== date) form.scheduleId = null
}

function selectSlot(slot: ScheduleVo): void {
  // 原因: 切换日期的离场动画期间旧时段仍可能接收点击，须校验所属日期匹配
  if (slot.workDate === selectedDate.value && bookable(slot)) form.scheduleId = slot.id ?? null
}

watch(() => form.petId, (value) => { if (value) errors.petId = '' })
watch(() => form.scheduleId, (value) => {
  if (value) errors.scheduleId = ''
  changed.value = ''
})
watch(() => form.symptom, (value) => { if (value.trim()) errors.symptom = '' })
watch([selectedDate, scheduleSection], () => {
  void nextTick().then(() => {
    const strip = scheduleSection.value?.querySelector('.date-strip')
    const active = strip?.querySelector<HTMLElement>('.date-option.on')
    if (strip && active) strip.scrollTo({ left: active.offsetLeft, behavior: 'auto' })
  })
})

watch(ctaBar, (element) => {
  ctaObserver?.disconnect()
  if (!element) return
  ctaObserver = new ResizeObserver(() => { ctaHeight.value = Math.ceil(element.getBoundingClientRect().height) })
  ctaObserver.observe(element)
})

async function focusError(field: ErrorField): Promise<void> {
  await nextTick()
  const section = { petId: petSection, scheduleId: scheduleSection, symptom: symptomSection }[field].value
  if (!section) return
  const target = section.querySelector<HTMLElement>('input, textarea, .slot:not(:disabled)')
    || section.querySelector<HTMLElement>('button:not(:disabled)')
    || section
  target.focus({ preventScroll: true })
  section.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

// 原因: 页面停留期间若跨过已选时段结束时间，立即清空选中防带入提交
watch(nowTick, () => {
  if (!form.scheduleId || !picked.value) return
  if (isEnded(picked.value)) {
    form.scheduleId = null
    errors.scheduleId = '已选时段已结束，请重新选择'
  }
})

function petSaved(pet?: PetVo) {
  if (!pet) return void loadPets(true)
  myPets.value = [pet, ...myPets.value.filter(row => row.id !== pet.id)]
  form.petId = pet.id
  petsFailed.value = false
}

async function loadPets(keep = false): Promise<void> {
  petsFailed.value = false
  try {
    myPets.value = (await pets()) || []
    form.petId = pickAfterLoad(myPets.value, form.petId, keep)
  } catch {
    // 原因: 宠物档案加载失败不影响医生与号源展示，仅将该区块切换为局部重试
    myPets.value = []
    form.petId = null
    petsFailed.value = true
  }
}

async function reloadSlots(): Promise<void> {
  const before = picked.value
  const original = conditions()
  const version = ++slotVersion
  slotsBusy.value = true
  try {
    const [slots] = await Promise.all([doctorSchedules(doctorId, { days: days.value }), loadClinics()])
    if (version !== slotVersion) return
    slotList.value = slots || []
    if (before && picked.value?.id === before.id && picked.value?.conditionVersion !== before.conditionVersion) {
      changed.value = '原挂号条件为 ' + original + '。当前为 ' + conditions() + '。请重新确认。'
    }
  } finally {
    if (version === slotVersion) slotsBusy.value = false
  }
  syncSelection()
}

function syncSelection() {
  if (form.scheduleId && (!picked.value || !bookable(picked.value))) {
    form.scheduleId = null
    errors.scheduleId = '原选时段已不可预约，请重新选择'
  }
  if (picked.value?.workDate) selectedDate.value = picked.value.workDate
  else if (!grouped.value.some((g) => g.date === selectedDate.value)) {
    selectedDate.value = (grouped.value.find((g) => g.list.some(bookable)) || grouped.value[0])?.date || ''
  }
}

function validateBeforeSubmit(): ErrorField | undefined {
  errors.scheduleId = form.scheduleId ? '' : '请选择就诊时段'
  errors.petId = form.petId ? '' : '请选择就诊宠物'
  if (referralId.value && form.petId !== referralPet.value) {
    errors.petId = '到院建议仅限原问诊宠物，请核对后再提交。'
  }
  errors.symptom = form.symptom.trim() ? '' : '请描述宠物的症状'
  // 原因: 60 秒轮询时钟可能未触发更新，提交前必须取当前实时时刻兜底重校
  if (form.scheduleId && (!picked.value || !bookable(picked.value) || isEnded(picked.value, localNow()))) {
    form.scheduleId = null
    errors.scheduleId = '已选时段已不可预约，请重新选择'
  }
  return (['scheduleId', 'petId', 'symptom'] as const).find((field) => Boolean(errors[field]))
}

function duplicateBooking(error: unknown) {
  return error instanceof Error && error.message.includes('已预约此时段')
}

function isSlotError(error: unknown): error is Error {
  return error instanceof Error && /变化|变更|调整|过期|停诊|号源|已满|约满|时段|条件/.test(error.message)
}

function conditions() {
  const where = clinic.value ? clinic.value.name + ' ' + clinicAddress(clinic.value.address) : '待核对院区'
  return [where, doctor.value?.name, serviceName.value, picked.value?.workDate, slotLabel.value, money(amount.value),
    picked.value?.bookingCutoff ? '挂号截止 ' + picked.value.bookingCutoff : undefined].filter(Boolean).join(' · ')
}

async function refreshConditions(message: string, previous: string) {
  try {
    const [doc] = await Promise.all([doctorDetail(doctorId), reloadSlots()])
    doctor.value = doc
    changed.value = '原挂号条件为 ' + previous + '。当前为 ' + conditions() + '。请核对后重新提交。'
  } catch {
    changed.value = '挂号条件已变化，请刷新后重新核对。'
  }
  errors.scheduleId = message
  await focusError('scheduleId')
}

const submitBusy = computed(() => pending.value || uploadPending.value || slotsBusy.value || busy.value || loader.loading.value)

async function confirmTerms(scheduleId: number) {
  if (!addressReady.value || !picked.value?.conditionVersion || amount.value == null) {
    errors.scheduleId = '请刷新号源，核对院区地址和费用后再提交'
    void focusError('scheduleId')
    return false
  }
  if (changed.value && !await confirmation.ask(changed.value + '确认按当前条件挂号？', '确认挂号条件')) return false
  if (!draft.active() || scheduleId !== form.scheduleId) return false
  return confirmClinicDistance(clinic.value?.id, scheduleId, deadlineHint.value)
}

function termsUnchanged(petId: number, scheduleId: number, version: ScheduleVo['conditionVersion'], previous: string) {
  return petId === form.petId && scheduleId === form.scheduleId && version === picked.value?.conditionVersion &&
    previous === conditions() && addressReady.value && !slotsBusy.value && !uploadPending.value
}

async function submit(): Promise<void> {
  if (submitBusy.value) return
  if (paidOrder.value) {
    await router.replace(`/order/${paidOrder.value.id}`)
    return
  }
  const invalidField = validateBeforeSubmit()
  if (invalidField) {
    await focusError(invalidField)
    return
  }
  const { petId, scheduleId } = form
  if (!petId || !scheduleId) return
  const previous = conditions()
  const version = picked.value?.conditionVersion
  busy.value = true
  try {
    if (!await confirmTerms(scheduleId) || !draft.active()) return
    if (!termsUnchanged(petId, scheduleId, version, previous)) {
      errors.scheduleId = '挂号信息已变化，请重新核对后提交'
      return
    }
    const invalid = validateBeforeSubmit()
    if (invalid) return await focusError(invalid)
    await send({ doctorId, petId, scheduleId, symptom: form.symptom.trim(), images: form.images,
      serviceItemId, conditionVersion: version, shareHistory: shareHistory.value, referralId: referralId.value,
      shareSummary: Boolean(referralId.value && shareSummary.value) }, previous)
  } catch (error) {
    if (duplicateBooking(error)) {
      changed.value = ''
      errors.scheduleId = '该宠物已预约此时段，请改选时段或更换宠物。'
      await focusError('scheduleId')
    } else if (isSlotError(error)) {
      await refreshConditions(error.message, previous)
    }
  } finally {
    busy.value = false
  }
}

function leavePayment(): void {
  if (paidOrder.value) void router.replace(`/order/${paidOrder.value.id}`)
}

function goBack(): void {
  const state = window.history.state as { back?: unknown } | null
  if (state?.back) router.back()
  else void router.replace(`/doctor/${doctorId}`)
}

function onPetChange(value: unknown): void {
  if (busy.value) return
  if (errors.scheduleId.includes('已预约此时段')) errors.scheduleId = ''
  form.petId = typeof value === 'number' ? value : null
}

function onSymptomFocus(event: FocusEvent): void {
  if (event.target instanceof HTMLElement) event.target.scrollIntoView({ block: 'center' })
}

onMounted(() => {
  locate()
  if (serviceItemId) void listServices().then(items => { serviceItems.value = items }).catch(() => undefined)
  void lookup()
  void load()
})

onBeforeUnmount(() => {
  ctaObserver?.disconnect()
})

async function load(): Promise<void> {
  const d = await loader.run(async () => {
    const [doc] = await Promise.all([doctorDetail(doctorId), reloadSlots(), loadPets(true)])
    return doc
  })
  if (d === undefined) return
  doctor.value = d
  await draft.start()
  if (!pickedPet.value) form.petId = null
  if (form.scheduleId && (!picked.value || !bookable(picked.value))) {
    errors.scheduleId = '草稿中的时段已不可预约，请重新选择'
    form.scheduleId = null
  }
  if (picked.value?.workDate) selectedDate.value = picked.value.workDate
  if (d && d.status !== 1) form.scheduleId = null
}

</script>

<template>
  <div class="pc-narrow has-cta booking-page" :style="{ '--cta-bar-height': `${ctaHeight}px` }" :aria-busy="loader.loading.value">
    <header class="page-head">
      <el-button class="back pc-control" aria-label="返回上一页" @click="goBack">
        <el-icon><ArrowLeft /></el-icon>
      </el-button>
      <h1 class="pc-title">确认挂号</h1>
    </header>
    <section v-if="pending" class="pc-card blk" role="status">
      <h2 class="bh-t">{{ recovered ? '已找到上次预约' : '核对上次挂号结果' }}</h2>
      <p>{{ pending.summary }}</p>
      <p v-if="notice">{{ notice }}</p>
      <template v-if="recovered">
        <p>{{ recovered.petName }} · {{ recovered.orderNo }}</p>
        <router-link :to="'/order/' + recovered.id">{{ recovered.status === 0 && recovered.payStatus === 0 ? '继续付款' : '查看原单' }}</router-link>
        <el-button v-if="recovered.status === 0 && recovered.payStatus === 0" link :disabled="checking" @click="cancel">取消原单</el-button>
      </template>
      <template v-else>
        <el-button :loading="checking" :disabled="busy" @click="lookup">核对结果</el-button>
        <el-button :disabled="checking || busy" @click="retry">按原内容重试</el-button>
      </template>
      <el-button link :disabled="checking || busy" @click="another">另约一次</el-button>
    </section>
    <LoadFailure v-if="phase === 'failed'" @retry="load" />
    <div v-else-if="phase === 'initial'" class="sk-booking" aria-hidden="true">
      <div class="sk-row">
        <el-skeleton-item variant="circle" class="sk sk-circle sk-doc-ava" />
        <div class="sk-stack sk-grow">
          <el-skeleton-item class="sk sk-line sk-w-35" />
          <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-50" />
        </div>
      </div>
      <div class="pc-card sk-card blk">
        <el-skeleton-item class="sk sk-line sk-w-25" />
        <div class="sk-date-row">
          <el-skeleton-item v-for="i in 4" :key="i" class="sk sk-date-cell" />
        </div>
        <div class="sk-slot-row">
          <el-skeleton-item v-for="i in 3" :key="i" class="sk sk-slot-cell" />
        </div>
      </div>
      <div class="pc-card sk-card blk">
        <el-skeleton-item class="sk sk-line sk-w-25" />
        <div class="sk-pet-row">
          <el-skeleton-item v-for="i in 2" :key="i" class="sk sk-pet-cell" />
        </div>
      </div>
      <div class="pc-card sk-card blk">
        <el-skeleton-item class="sk sk-line sk-w-25" />
        <el-skeleton-item class="sk sk-area" />
      </div>
    </div>
    <EmptyState v-else-if="phase === 'empty'" description="暂无医生信息" />
    <template v-else-if="doctor">

    <section class="who">
      <el-avatar :size="48" :src="$imageUrl(doctor.avatar)" alt="">{{ doctor.name?.[0] }}</el-avatar>
      <div class="who-id">
        <b>{{ doctor.name }}</b>
        <span>{{ doctor.title }} · {{ doctor.departmentName }}</span>
        <span v-if="serviceName">服务项目 · {{ serviceName }}</span>
        <span v-if="clinic && addressReady">{{ clinic.name }} · {{ clinicAddress(clinic.address) }} {{ distanceLabel(clinic) }}</span>
        <span v-else role="alert">待核对院区地址 <el-button link @click="reloadSlots()">重试</el-button></span>
        <span v-if="mode === 'pending'">正在定位，可等待或在提交时手动确认院区</span>
        <span v-if="deadlineHint">{{ deadlineHint }}</span>
        <router-link :to="{ path: '/doctors', query: { petId: form.petId, serviceItemId, referralId } }">换近院</router-link>
      </div>
    </section>
    <p v-if="changed" role="alert">{{ changed }}</p>
    <p v-if="doctor.status !== 1" class="notice" role="status">
      <span class="dot" aria-hidden="true" />该医生目前停诊，暂时无法挂号
    </p>

    <!-- 原因: 排班时段会被其他用户抢占且多数入口已带号进来，置于首位优先确认 -->
    <section ref="scheduleSection" class="pc-card blk" :class="{ invalid: errors.scheduleId }" tabindex="-1">
      <h2 class="bh-t">就诊时段 <el-button link :loading="slotsBusy" @click="reloadSlots()">刷新号源</el-button></h2>
      <el-button-group aria-label="排班日期范围">
        <el-button v-for="n in [7, 14, 30]" :key="n" size="small" :aria-pressed="days === n"
                   :type="days === n ? 'primary' : 'default'" @click="days = n; reloadSlots()">{{ n }} 天</el-button>
      </el-button-group>
      <div v-if="grouped.length" class="days">
        <div class="date-strip pc-date-strip" role="group" aria-label="选择就诊日期">
          <el-button v-for="g in grouped" :key="g.date" class="date-option pc-date-option pc-control"
                  :class="{ on: selectedDate === g.date && doctor.status === 1, empty: !dayRemain(g) }"
                  :aria-pressed="selectedDate === g.date && doctor.status === 1"
                  :aria-label="`${dayLabel(g.date)} ${toDate(g.date)}，${dayRemain(g) ? `${dayRemain(g)} 个号` : '无号'}`"
                  @click="selectDate(g.date)">
            <b>{{ dayLabel(g.date).split(' ').at(-1) }}</b>
            <span class="dt">{{ toDate(g.date).slice(5).replace('-', '/') }}</span>
            <span class="date-state">{{ dayRemain(g) ? `${dayRemain(g)} 个号` : '无号' }}</span>
          </el-button>
        </div>
        <Transition name="day-switch" mode="out-in">
          <div v-if="currentDay" :key="selectedDate" class="row" role="group" :aria-label="`${toDate(selectedDate)} 就诊时段`" :aria-describedby="errors.scheduleId ? 'booking-slot-error' : undefined">
            <el-button v-for="s in currentDay.list" :key="s.id" class="slot pc-control"
                    :class="{ off: !bookable(s), on: form.scheduleId === s.id }"
                    :aria-pressed="form.scheduleId === s.id" :disabled="!bookable(s)" @click="selectSlot(s)">
              <span class="pd">{{ text(PERIOD, s.period) }}</span>
              <span class="tm">{{ s.startTime?.slice(0, 5) }}–{{ s.endTime?.slice(0, 5) }}</span>
              <span class="rm">
                {{ doctor.status !== 1 ? '医生停诊' : s.doctorAvailable === false || s.status !== 1 ? '已停诊' : isEnded(s) ? '已结束' : (s.remainNum ?? 0) > 0 ? `剩 ${s.remainNum ?? 0} 个号` : '约满' }}
              </span>
            </el-button>
          </div>
        </Transition>
      </div>
      <EmptyState v-else size="compact" description="该医生近 7 天暂无排班">
        <router-link to="/doctors" custom v-slot="{ href, navigate }">
          <el-button tag="a" :href="href" @click="navigate">换一位医生</el-button>
        </router-link>
      </EmptyState>
      <p v-if="errors.scheduleId" id="booking-slot-error" class="field-error" role="alert">
        {{ errors.scheduleId }}
        <router-link v-if="errors.scheduleId.includes('已预约此时段')" to="/me/orders">查看已有预约</router-link>
      </p>
    </section>

    <section ref="petSection" class="pc-card blk" :class="{ invalid: errors.petId }" tabindex="-1">
      <div v-if="petsFailed" class="block-fail">
        <h2 class="bh-t">就诊宠物</h2>
        <p class="pc-muted">宠物档案暂时没加载出来</p>
        <el-button @click="loadPets(true)">重新加载</el-button>
      </div>
      <PetPicker v-else :model-value="form.petId ?? undefined" :pets="myPets" radio-name="booking-pet" title="就诊宠物"
                 :error="errors.petId" error-id="booking-pet-error" @update:model-value="onPetChange" @add="petOpen = true" />
    </section>

    <section ref="symptomSection" class="pc-card blk" :class="{ invalid: errors.symptom }" tabindex="-1">
      <h2 class="bh-t">症状描述<span class="pc-muted required">必填</span></h2>
      <el-input :disabled="!form.petId || busy" v-model="form.symptom" type="textarea" aria-label="症状描述" aria-required="true" :aria-invalid="!!errors.symptom" :aria-describedby="errors.symptom ? 'booking-symptom-error' : undefined" :rows="3" maxlength="500" show-word-limit
                placeholder="何时开始不适？有哪些症状？是否用过药？"
                @focus="onSymptomFocus" />
      <p v-if="errors.symptom" id="booking-symptom-error" class="field-error" role="alert">{{ errors.symptom }}</p>
      <h2 class="bh-t extra">患处照片<span class="pc-muted required">选填</span></h2>
      <ImageUpload v-if="form.petId" :key="form.petId" :clinic-id="doctor.clinicId" purpose="BOOKING"
                   @pending="uploadPending = $event" v-model="form.images" :max="6" />
      <p v-else class="pc-muted">先选择宠物，再核对症状和照片。</p>
      <el-checkbox v-model="shareHistory" :disabled="!form.petId || busy">授权本次接诊医生查看该宠物的跨院病历</el-checkbox>
      <div v-if="referralId">
        <p class="pc-muted">本次到院建议仅适用于原问诊宠物，请核对宠物和就诊时间。</p>
        <el-checkbox v-model="shareSummary" :disabled="form.petId !== referralPet || busy">向到院接诊医生共享本次问诊小结</el-checkbox>
      </div>
    </section>

    <div ref="ctaBar" class="cta-bar pc-cta-bar">
      <div class="cta-info">
        <p class="selection" :class="{ picked: picked && pickedPet }" aria-live="polite">{{ nextHint }}</p>
        <p class="sum">
          <span class="pc-muted">到院问诊费</span>
          <b>{{ amount == null ? '待确认' : money(amount) }}</b>
        </p>
      </div>
      <el-button type="primary" size="large" class="go" :loading="busy" :disabled="!!pending || slotsBusy || uploadPending || doctor.status !== 1 || !hasBookable" @click="submit">提交挂号</el-button>
    </div>

    <PetForm compact v-model="petOpen" @saved="petSaved" />

    <PaymentTicket v-model="payOpen" :order="paidOrder" @closed="leavePayment" />
    </template>
  </div>
</template>

<style scoped>
/* 标题与返回同一行：返回不额外占一行高度，首屏尽量早露出时段 */
.page-head { display: flex; align-items: center; gap: 4px; margin: 8px 0 16px; }
.page-head .pc-title { margin: 0; }
.back {
  width: 44px; height: 44px; margin-left: -12px; padding: 0; border: 0;
  display: grid; place-items: center; background: none; color: var(--color-ink);
  font-size: 18px; cursor: pointer; border-radius: var(--radius-full);
}
@media (hover: hover) and (pointer: fine) {
  .back:hover { background: var(--color-surface-strong); }
}

/* 医生是谁属于上下文，不做成又一张卡片，也不再加分隔线——下面的卡已经足够分开 */
.who { display: flex; align-items: center; gap: 12px; padding: 0 2px 4px; }
.who-id { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.who-id b { font-size: 17px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.who-id span { color: var(--color-muted); font-size: var(--font-label); line-height: 1.5; overflow-wrap: anywhere; }
/* 停诊是终止态，用灰而不是错误红：用户没有做错事 */
.notice {
  display: flex; align-items: flex-start; gap: 8px;
  margin: 14px 0 0; padding: 10px 12px; border-radius: var(--radius-sm);
  background: var(--color-terminated-soft); color: var(--color-body);
  font-size: var(--font-label); line-height: 1.6;
}
.notice .dot { flex: none; width: 6px; height: 6px; margin-top: 7px; border-radius: 50%; background: var(--color-terminated); }

.blk { margin-top: 12px; scroll-margin-top: 80px; scroll-margin-bottom: calc(var(--tab-bar-height) + var(--cta-bar-height) + 16px); }
.blk.invalid { border-color: var(--color-danger-text); }
.field-error { margin: 10px 0 0; color: var(--color-danger-text); font-size: var(--font-label); line-height: 1.6; }
.bh-t { margin: 0 0 12px; font-size: 16px; font-weight: 600; line-height: 1.5; }
.bh-t.extra { margin-top: 22px; }
.required { margin-left: 8px; font-weight: 400; }

/* 宠物卡的同名样式已随 PetPicker 走；时段名 .pd 仍要这条基础样式 */
.pd { font-size: var(--font-label); color: var(--color-muted); white-space: normal; overflow-wrap: anywhere; }

.days { margin-top: 4px; }
/* 日期条外壳与选中态走公共 .pc-date-strip / .pc-date-option；
   这里只留本页的滚动容器偏移与「整天无号」态。 */
.date-strip { position: relative; overflow-x: auto; padding: 4px 3px 10px; margin: -4px -3px 4px; }
.date-option {
  flex: 0 0 78px; min-height: 80px; justify-content: center;
  padding: 8px 6px;
}
/* 整天无号：弱化成虚线，和可约日期拉开，但保留点开查看的能力 */
.date-option.empty:not(.on) { background: var(--color-surface-soft); border-style: dashed; }
.date-option.empty:not(.on) .dt, .date-option.empty:not(.on) .date-state { color: var(--color-muted-soft); }
.day-switch-enter-active, .day-switch-leave-active { transition: opacity .12s var(--ease), transform .12s var(--ease); }
.day-switch-enter-from, .day-switch-leave-to { opacity: 0; transform: translateY(3px); }
.row {
  display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px;
  scroll-snap-type: x mandatory;
}
/* 三个时段在手机宽度内铺满；更长的时段表才横向滚动 */
.slot {
  flex: 1 1 0; min-width: 96px; min-height: 76px; scroll-snap-align: start;
  border: 1px solid var(--color-hairline); background: var(--color-canvas);
  border-radius: var(--radius-sm); padding: 10px 12px; cursor: pointer; display: flex;
  flex-direction: column; justify-content: center; gap: 2px; text-align: left;
  transition: border-color .18s var(--ease), background-color .18s var(--ease), color .18s var(--ease);
}
.slot .pd { font-size: var(--font-label); font-weight: 600; line-height: 1.5; }
.slot .tm { font-size: var(--font-meta); color: var(--color-muted); line-height: 1.5; white-space: nowrap; font-variant-numeric: tabular-nums; }
.slot .rm { font-size: var(--font-meta); color: var(--color-body); line-height: 1.5; white-space: nowrap; }
@media (hover: hover) and (pointer: fine) {
  .slot:not(.off):hover { border-color: var(--color-border-strong); }
}
.slot.on { border-color: var(--color-ink); background: var(--color-ink); color: var(--color-on-primary); }
.slot.on .pd, .slot.on .tm, .slot.on .rm { color: var(--color-on-primary); }
.slot.on .tm, .slot.on .rm { opacity: .82; }
.slot.off { cursor: not-allowed; background: var(--color-surface-soft); border-style: dashed; }
.slot.off .pd, .slot.off .tm, .slot.off .rm { color: var(--color-muted-soft); }

.block-fail p { margin: 0 0 12px; }

/* sticky CTA 条坐在 tab bar 之上，不是屏幕底部。
   位置、宽度上限与白底投影走公共 .pc-cta-bar；这里留高度与内部排布。
   min-height 不用 height：内容换行时条要跟着长，ResizeObserver 再把实测值写回 --cta-bar-height。 */
.cta-bar {
  min-height: 84px;
  display: flex; align-items: center; gap: 12px; padding: 12px 16px;
}
.cta-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.selection { margin: 0; color: var(--color-muted); font-size: var(--font-label); line-height: 1.5; overflow-wrap: anywhere; }
.selection.picked { color: var(--color-ink); font-weight: 600; }
.sum { margin: 0; display: flex; align-items: baseline; gap: 6px; min-width: 0; overflow-wrap: anywhere; }
.sum b { font-size: 22px; font-weight: 700; line-height: 1.35; }
.cta-bar .go { flex: none; margin-left: 0; min-width: 128px; }
@media (max-width: 359px) {
  .cta-bar .go { min-width: 112px; }
  /* 320px 放不下三个时段，横滚会把第三块切成半截；改成两列换行更好读 */
  .row { flex-wrap: wrap; overflow-x: visible; }
  .slot { flex: 1 1 calc(50% - 4px); min-width: 0; }
}
@media (max-width: 279px) {
  .cta-bar { flex-direction: column; align-items: stretch; gap: 8px; }
  .cta-bar .go { width: 100%; min-width: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .day-switch-enter-active, .day-switch-leave-active { transition: none; }
  .day-switch-enter-from, .day-switch-leave-to { transform: none; }
}
.sk-booking { min-height: 540px; }
.sk-doc-ava { width: 48px; height: 48px; }
.sk-grow { flex: 1; min-width: 0; }
.sk-date-row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.sk-date-cell { height: 80px; border-radius: var(--radius-sm); }
.sk-slot-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.sk-slot-cell { height: 76px; border-radius: var(--radius-sm); }
.sk-pet-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.sk-pet-cell { height: 64px; border-radius: var(--radius-sm); }
.sk-area { height: 92px; border-radius: var(--radius-sm); }

</style>
