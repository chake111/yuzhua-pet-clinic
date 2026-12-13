<script setup lang="ts">
import { useSafeBack } from '@/composables/useSafeBack'
const back = useSafeBack('/me/orders')
import { useFormDraft } from '@/composables/useFormDraft'
import { useUserStore } from '@/stores/client'
import EmptyState from '@/components/EmptyState.vue'
import LoadFailure from '@/components/LoadFailure.vue'
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import type { AppointmentVo } from '@/api/types'
import { appointmentDetail, submitReview } from '@/api/user'
import { toDate } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import ImageUpload from '@/components/ImageUpload.vue'

type RatingKey = 'rating' | 'attitudeScore' | 'effectScore'

interface ReviewFormState {
  appointmentId: number
  rating: number
  attitudeScore: number
  effectScore: number
  content: string
  images: string
  isAnonymous: number
}

const route = useRoute()
const router = useRouter()
const orderId = Number(route.params.orderId)
const order = ref<AppointmentVo | null>(null)
const busy = ref(false)
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({
  loading: loader.loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: order.value !== null
}))

const form = reactive<ReviewFormState>({
  appointmentId: orderId,
  rating: 5,
  attitudeScore: 5,
  effectScore: 5,
  content: '',
  images: '',
  isAnonymous: 0
})

const invalid = ref(false)
const comment = ref<{focus: () => void}>()
const uploadPending = ref(false)
const draft = useFormDraft(form, 'review:' + orderId, useUserStore().userId)
const dims: ReadonlyArray<{ key: RatingKey; label: string }> = [
  { key: 'rating', label: '综合评分' },
  { key: 'attitudeScore', label: '服务态度' },
  { key: 'effectScore', label: '诊疗效果' }
]

async function submit(): Promise<void> {
  if (uploadPending.value) return
  if (busy.value) return
  if (!form.content.trim() && form.rating <= 3) {
    invalid.value = true
    comment.value?.focus()
    return
  }
  busy.value = true
  try {
    await submitReview({ ...form, content: form.content.trim() || undefined })
    draft.saved()
    ElMessage.success('评价已提交')
    void router.replace(`/order/${orderId}`)
  } catch {
    // 原因: 请求层已提示失败原因，此处保留评价内容与评分供重试
  } finally {
    busy.value = false
  }
}

async function load(): Promise<void> {
  const data = await loader.run(() => appointmentDetail(orderId))
  if (data === undefined) return
  order.value = data
  if (data?.status === 2 && !data.isReviewed) await draft.start()
  if (order.value?.isReviewed === 1) {
    ElMessage.info('这次就诊已经评价过了')
    void router.replace(`/order/${orderId}`)
  }
}
onMounted(() => {
  void load()
})

</script>

<template>
  <div class="pc-narrow">
    <h1 class="pc-title">评价本次就诊</h1>
    <div class="content" :aria-busy="loader.loading.value">
      <LoadFailure v-if="phase === 'failed'" @retry="load" />
      <div v-else-if="phase === 'initial'" class="sk-stack" aria-hidden="true">
        <div class="pc-card sk-row">
          <el-skeleton-item variant="circle" class="sk sk-circle sk-rev-ava" />
          <div class="sk-stack sk-grow">
            <el-skeleton-item class="sk sk-line sk-w-35" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-50" />
          </div>
          <el-skeleton-item variant="caption" class="sk sk-line-sm sk-rev-date" />
        </div>
        <div class="pc-card sk-card">
          <div v-for="i in 3" :key="i" class="sk-stack sk-rate-item">
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-25" />
            <el-skeleton-item class="sk sk-stars" />
          </div>
        </div>
        <div class="pc-card sk-card">
          <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-25" />
          <el-skeleton-item class="sk sk-rev-area" />
          <el-skeleton-item class="sk sk-rev-img" />
        </div>
        <div class="sk-row sk-rev-ops">
          <el-skeleton-item variant="button" class="sk sk-btn sk-rev-cancel" />
          <el-skeleton-item variant="button" class="sk sk-btn sk-grow" />
        </div>
      </div>
      <template v-else-if="order?.status === 2 && !order.isReviewed">
        <section class="pc-card who">
          <el-avatar :size="44" :src="$imageUrl(order.doctorAvatar)" alt="">{{ order.doctorName?.[0] }}</el-avatar>
          <div class="w1">
            <b>{{ order.doctorName }}</b>
            <span class="pc-muted">{{ order.doctorTitle }} {{ order.departmentName }}</span>
          </div>
          <div class="w2 pc-muted">
            {{ toDate(order.appointmentDate) }}<br>{{ order.petName }}
          </div>
        </section>

        <section class="pc-card">
          <div v-for="d in dims" :key="d.key" class="rate">
            <span class="lb">{{ d.label }}</span>
            <el-rate v-model="form[d.key]" :aria-label="d.label" show-text :texts="['很差', '较差', '一般', '满意', '非常满意']" size="large" />
          </div>
        </section>

        <section class="pc-card blk">
          <p class="lb">就诊体验</p>
          <small v-if="form.rating <= 3" :role="invalid ? 'alert' : 'status'">三星及以下请填写评语</small>
          <el-input ref="comment" v-model="form.content" @input="invalid = false" type="textarea" :rows="5" maxlength="500" show-word-limit
                    aria-label="就诊体验" placeholder="分享医生沟通、候诊和诊疗过程中的感受" />
          <p class="lb sub">上传图片</p>
          <ImageUpload purpose="REVIEW" @pending="uploadPending = $event" v-model="form.images" :max="6" />
          <label class="anon">
            <el-switch v-model="form.isAnonymous" :active-value="1" :inactive-value="0" aria-label="匿名评价" />
            <span class="pc-muted">匿名评价</span>
          </label>
        </section>

        <div class="ops">
          <el-button size="large" @click="back()">暂不评价</el-button>
          <el-button size="large" type="primary" class="go" :loading="busy" :disabled="uploadPending" @click="submit">提交评价</el-button>
        </div>
      </template>
      <EmptyState v-else :description="order && order.status !== 2 ? '就诊完成后可以评价' : '暂无可评价的预约'" />
    </div>
  </div>
</template>

<style scoped>
.content { min-height: 460px; }
.sk-rev-ava { width: 44px; height: 44px; }
.sk-grow { flex: 1; gap: 6px; }
.sk-rev-date { width: 72px; }
.sk-rate-item { gap: 8px; padding: 6px 0; }
.sk-rate-item + .sk-rate-item { border-top: 1px dashed var(--color-hairline); }
.sk-stars { width: 168px; height: 22px; }
.sk-rev-area { height: 112px; border-radius: var(--radius-sm); }
.sk-rev-img { width: 84px; height: 84px; border-radius: var(--radius-sm); }
.sk-rev-ops { margin-top: 8px; }
.sk-rev-cancel { width: 96px; }
.who { display: flex; align-items: center; gap: 12px; }
.w1 { flex: 1; display: flex; flex-direction: column; }
.w1 b { font-size: 16px; font-weight: 600; color: var(--color-ink); }
.w2 { text-align: right; font-size: 13px; line-height: 1.6; }
.rate { display: flex; flex-direction: column; gap: 4px; padding: 8px 0; }
.rate + .rate { border-top: 1px dashed var(--color-hairline); }
.lb { font-size: 14px; font-weight: 600; color: var(--color-ink); }
.blk { margin-top: 12px; }
.blk .lb { display: block; margin-bottom: 8px; }
.sub { margin-top: 16px; }
.anon { display: flex; align-items: center; gap: 8px; margin-top: 16px; }
.ops { display: flex; gap: 12px; margin: 20px 0 8px; }
.ops .go { flex: 1; }
.who { flex-wrap: wrap; margin-bottom: 12px; }
.w1 { min-width: 100px; gap: 4px; overflow-wrap: anywhere; }
.w2 { margin-left: auto; }
.rate :deep(.el-rate__text) { font-size: var(--font-label); }
.ops .el-button { margin-left: 0; }
</style>
