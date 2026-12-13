<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { paymentDetail } from '@/api/user'
import LoadFailure from '@/components/LoadFailure.vue'

const props = defineProps<{ payNo: string; receipt: boolean }>()
const router = useRouter()
const error = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
let stopped = false

// 原因: 收银台回执可能早于医院入账，单号和归属由登录后的查单接口核实。
async function resolveOrder(tries = 0): Promise<void> {
  error.value = ''
  try {
    const payment = await paymentDetail(props.payNo)
    if (stopped) return
    if (payment.payNo !== props.payNo || !payment.appointmentId) throw new Error()
    if (props.receipt && payment.status === 'PENDING') {
      if (tries < 6) timer = setTimeout(() => void resolveOrder(tries + 1), 2000)
      else error.value = '医院还在核对这笔付款，请稍后重查，避免重复付款。'
      return
    }
    const paid = payment.status === 'PAID' && !payment.refundStatus
    await router.replace({ path: '/order/' + payment.appointmentId, hash: paid ? '#receipt' : '' })
  } catch {
    error.value = '暂时无法核对付款结果，请稍后重试。'
  }
}

onMounted(() => void resolveOrder())
onBeforeUnmount(() => {
  stopped = true
  clearTimeout(timer)
})
</script>

<template>
  <section class="pc-narrow result">
    <h1 class="pc-title">核对预约</h1>
    <LoadFailure v-if="error" :message="error" @retry="resolveOrder()" />
    <p v-else role="status">{{ receipt ? '医院正在核对付款结果，请勿重复付款。' : '正在查找本次预约…' }}</p>
    <router-link to="/me/orders" replace>查看我的预约</router-link>
  </section>
</template>

<style scoped>
.result { padding: 40px var(--page-margin); text-align: center; }
.result a { display: inline-block; margin-top: 16px; padding: 12px; text-decoration: underline; }
</style>
