<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { ElMessageBox } from '@/utils/messageBox'
import { recheckRefund, recordFollowUp, refundEntries, visitFollowUps } from '@/api/admin'
import type { Schema } from '@/api/types'
import { money, paymentChannelName, toDateTime } from '@/utils/format'

const emit = defineEmits<{ changed: [] }>()
const open = ref(false)
const finance = ref(false)
const history = ref(false)
const page = ref(1)
const total = ref(0)
const visits = ref<Schema<'VisitFollowUpVo'>[]>([])
const refunds = ref<Schema<'RefundEntryVo'>[]>([])
const outstanding = ref<number>()
const pending = ref<number>()
const busy = ref(false)
const failed = ref(false)
const pageSize = 10

async function counts() {
  try {
    const [v, r] = await Promise.all([visitFollowUps({ pageSize: 1 }), refundEntries({ pageSize: 1 })])
    outstanding.value = v.total
    pending.value = r.total
  } catch {
    outstanding.value = pending.value = undefined
  }
}
onMounted(counts)

async function load(n = 1) {
  if (busy.value) return
  busy.value = true
  failed.value = false
  page.value = n
  const params = { history: history.value, pageNum: n, pageSize }
  try {
    if (finance.value) {
      const data = await refundEntries(params)
      refunds.value = data.records
      total.value = data.total
      if (!history.value) pending.value = data.total
    } else {
      const data = await visitFollowUps(params)
      visits.value = data.records
      total.value = data.total
      if (!history.value) outstanding.value = data.total
    }
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}

function show(isFinance: boolean) {
  finance.value = isFinance
  history.value = false
  open.value = true
  void load()
}

async function update(operation: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  try {
    await operation()
    ElMessage.success('已提交处理')
    emit('changed')
  } finally {
    busy.value = false
    void counts()
    void load()
  }
}

async function contact(id: number, cancel: boolean) {
  const result = await ElMessageBox.prompt(cancel
    ? '请填写宠主可见的取消原因。确认后将释放号源，已付款项原路退回。'
    : '请填写联系结果与交接事项，供院内交班使用。保存后可继续处理退款。', cancel ? '取消并退款' : '登记联系结果', {
    inputPattern: /^(?=.{1,200}$).*\S.*$/, inputErrorMessage: '请填写 1 至 200 字',
    confirmButtonText: cancel ? '确认取消预约' : '保存记录', cancelButtonText: '返回'
  }).catch(() => null)
  if (result) await update(() => recordFollowUp(id, { note: result.value.trim(), cancel }))
}

async function retry(row: Schema<'RefundEntryVo'>) {
  const ok = await ElMessageBox.confirm('请核对渠道记录，将按原退款号 ' + row.refundNo + ' 重查并重试退款 ' +
    money(row.amount) + '。渠道确认后自动结案。', '核实退款').then(() => true).catch(() => false)
  if (ok) await update(() => recheckRefund(row.appointmentId, row.refundNo))
}
</script>

<template>
  <section class="pc-card operations" aria-label="院务待办">
    <el-button :disabled="busy" @click="show(false)">停诊处理 {{ outstanding ?? '待查询' }}</el-button>
    <el-button :disabled="busy" @click="show(true)">渠道待核账 {{ pending ?? '待查询' }}</el-button>
    <el-dialog v-model="open" :title="finance ? '渠道退款流水' : '停诊处理'" width="min(740px, 95vw)" append-to-body>
      <el-checkbox v-model="history" :disabled="busy" @change="load()">{{ finance ? '含已退款' : '查看交接记录及处置结果' }}</el-checkbox>
      <el-button link :loading="busy" @click="load(page)">刷新</el-button>
      <p v-if="finance">按支付流水逐笔核对，含迟到款与重复收款，覆盖全部就诊日期。</p>
      <p v-if="failed" role="alert">查询失败，请刷新重试</p>
      <template v-else-if="!busy">
        <p v-if="!total">暂无记录</p>
        <template v-else-if="finance">
          <article v-for="r in refunds" :key="r.refundNo" class="entry">
            <router-link :to="'/admin/appointment/' + r.appointmentId">{{ r.orderNo }}</router-link>
            · {{ paymentChannelName(r.channel) }} · {{ money(r.amount) }} · {{ r.status === 'MANUAL' ? '人工核实' : r.status === 'REFUNDED' ? '已退款' : '退款中' }}
            <div>支付号 {{ r.payNo }} · {{ toDateTime(r.paidAt) }}</div>
            <div>退款号 {{ r.refundNo }} · {{ r.reason }} {{ r.completedAt ? toDateTime(r.completedAt) : '' }}</div>
            <el-button v-if="r.status === 'MANUAL'" @click="retry(r)">按原号核实并重试</el-button>
          </article>
        </template>
        <template v-else>
          <article v-for="v in visits" :key="v.appointmentId" class="entry">
            <router-link :to="'/admin/appointment/' + v.appointmentId">{{ v.orderNo }}</router-link>
            · {{ v.doctorName }} · {{ v.visitDate }} · 排班 #{{ v.scheduleId }}
            <div>{{ ['待接诊', '接诊中', '已完诊', '已取消', '未到诊'][v.status] }} {{ v.checkedIn ? '已报到' : '' }}</div>
            <div v-if="v.updatedAt">{{ toDateTime(v.updatedAt) }} {{ v.actor || '系统' }} · {{ v.note }}</div>
            <template v-if="!history">
              <el-button @click="contact(v.appointmentId, false)">登记联系结果</el-button>
              <span v-if="(v.checkedIn || v.status === 1) && !v.contactRecorded" class="pc-muted">登记后可取消并退款</span>
              <el-button v-else type="danger" plain @click="contact(v.appointmentId, true)">取消并退款</el-button>
            </template>
          </article>
        </template>
        <el-pagination v-if="total > pageSize" :current-page="page" :page-size="pageSize" :total="total"
                       layout="prev, pager, next" @current-change="load" />
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.operations { margin-block: 12px; padding: 12px; display: flex; flex-wrap: wrap; gap: 8px; }
.entry { padding-block: 12px; border-bottom: 1px solid var(--color-hairline); overflow-wrap: anywhere; line-height: 1.8; }
</style>
