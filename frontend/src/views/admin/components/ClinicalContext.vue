<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { clinicalHistory, clinicalPet } from '@/api/admin'
import type { MedicalRecordVo, Schema } from '@/api/types'
import { hasRealAllergy } from '@/domain/allergy'
import { VACCINE, text } from '@/utils/dict'
import { toDate } from '@/utils/format'

const props = defineProps<{ petId: number; appointmentId?: number; sessionId?: number }>()
const pet = ref<Schema<'ClinicalPetVo'>>()
const open = ref(false)
const records = ref<MedicalRecordVo[]>([])
const page = ref(1)
const total = ref(0)
const failed = ref(false)
const busy = ref(false)
let revision = 0
async function refresh() {
  const current = ++revision
  const query = { appointmentId: props.appointmentId, sessionId: props.sessionId }
  busy.value = true
  failed.value = false
  try {
    const [detail, history] = await Promise.all([
      clinicalPet(props.petId, query),
      open.value ? clinicalHistory(props.petId, { ...query, pageNum: page.value, pageSize: 5 }) : undefined
    ])
    if (current !== revision) return
    pet.value = detail
    if (!history || !open.value) return
    records.value = history.records
    total.value = history.total
  } catch {
    if (current !== revision) return
    clear()
    failed.value = true
  } finally {
    if (current === revision) busy.value = false
  }
}
function showHistory() {
  page.value = 1
  open.value = true
  void refresh()
}
defineExpose({ pet, showHistory })

function clear() {
  revision++
  pet.value = undefined
  records.value = []
  total.value = 0
  open.value = false
  busy.value = false
}
function visible() {
  if (document.hidden) clear()
  else void refresh()
}
let timer: ReturnType<typeof setInterval>
onMounted(() => {
  visible()
  document.addEventListener('visibilitychange', visible)
  timer = setInterval(() => { if (!document.hidden && !busy.value && pet.value) void refresh() }, 30000)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', visible)
  clear()
})
</script>
<template>
  <div class="clinical" aria-label="接诊档案">
    <template v-if="pet">
      <strong :class="{ alert: hasRealAllergy(pet.allergy) }">过敏史 · {{ pet.allergy?.trim() || '未填写，请核实' }}</strong>
      <span>{{ pet.weight == null ? '体重未填' : pet.weight + ' kg' }} · {{ pet.ageMonth == null ? '月龄未填' : pet.ageMonth + ' 个月' }}</span>
      <el-button link @click="showHistory">查看既往病历</el-button>
    </template>
    <el-button v-else-if="failed" link @click="refresh">档案暂不可用，重试</el-button>
    <span v-else role="status">正在核对宠物档案…</span>
    <el-drawer v-model="open" :title="busy ? '既往病历' : '既往病历（' + total + '）'" size="min(480px, 100vw)" append-to-body destroy-on-close>
      <b>{{ pet?.name }} · {{ pet?.species }} · {{ pet?.breed || '品种未填' }}</b>
      <p>病史 · {{ pet?.medicalHistory || '未填写' }}</p>
      <p>疫苗 · {{ text(VACCINE, pet?.vaccineStatus) }} · 驱虫 · {{ pet?.dewormFlag == null ? '未填写' : pet.dewormFlag ? '已驱虫' : '未驱虫' }}</p>
      <p>绝育 · {{ pet?.isNeutered == null ? '未填写' : pet.isNeutered ? '是' : '否' }}</p>
      <div v-loading="busy">
        <p v-if="!busy && !records.length">暂无既往病历</p>
        <article v-for="row in records" :key="row.id" class="visit">
          <b>{{ toDate(row.createTime) }} · {{ row.doctorName }}</b>
          <p>主诉 · {{ row.chiefComplaint || '未填写' }}</p>
          <p>诊断 · {{ row.diagnosis }}</p>
          <p>处方 · {{ row.prescription || '未填写' }}</p>
          <p>处置 · {{ row.treatment || '未填写' }}</p>
          <p>建议 · {{ row.advice || '未填写' }}</p>
        </article>
        <el-pagination v-if="total > 5" v-model:current-page="page" layout="prev, pager, next" :total="total" :page-size="5" @current-change="refresh" />
      </div>
    </el-drawer>
  </div>
</template>
<style scoped>
.clinical { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 18px; padding: 10px 16px; font-size: 14px; border-bottom: 1px solid var(--color-hairline); }
.clinical strong { max-width: 100%; max-height: 5em; overflow: auto; overflow-wrap: anywhere; }
.alert { color: var(--color-danger); }
.visit { border-top: 1px solid var(--color-hairline); padding: 14px 0; overflow-wrap: anywhere; white-space: pre-wrap; }
</style>
