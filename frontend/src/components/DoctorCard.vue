<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter, type RouteLocationRaw } from 'vue-router'
import EntryIcon from '@/components/EntryIcon.vue'
import { PERIOD, text } from '@/utils/dict'
import { clinicAddress, money } from '@/utils/format'
import StatusChip from '@/components/StatusChip.vue'
import type { DoctorVo } from '@/api/types'
import { clinics, distanceLabel } from '@/composables/nearby'

const props = withDefaults(defineProps<{
  doctor: DoctorVo
  online?: boolean
  to?: RouteLocationRaw
}>(), {
  to: ''
})

const router = useRouter()
const clinic = computed(() => clinics.value.find(c => c.id === props.doctor.clinicId))
const avatarError = ref(false)
watch(() => props.doctor?.avatar, () => { avatarError.value = false })
const tags = computed(() => (props.doctor.specialty || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 3))

function starFill(index: number): number {
  const val = Number(props.doctor.rating) || 0
  if (val >= index) return 100
  if (val <= index - 1) return 0
  return Math.round((val - (index - 1)) * 100)
}

function open(): void {
  void router.push(props.to || `/doctor/${props.doctor.id}`)
}
</script>

<template>
  <article class="doctor pc-card" @click="open">
    <div class="head">
      <span class="el-avatar el-avatar--circle ava" style="--el-avatar-size: 52px">
        <img v-if="doctor.avatar && !avatarError" :src="$imageUrl(doctor.avatar)" width="52" height="52" decoding="async" alt="" @error="avatarError = true" />
        <template v-else>{{ doctor.name?.[0] }}</template>
      </span>
      <div class="id">
        <div class="line1">
          <router-link class="name" :to="to || `/doctor/${doctor.id}`" @click.stop><b>{{ doctor.name }}</b></router-link>
          <span class="pc-muted">{{ doctor.title }}</span>
          <i v-if="doctor.onlineStatus === 1" class="dot" title="在线">在线</i>
        </div>
        <div class="pc-muted dep">{{ doctor.departmentName }} <span class="experience">{{ doctor.workYears || 0 }} 年经验</span></div>
      </div>
      <div v-if="online" class="fee"><b>图文问诊</b><span class="pc-muted">免费</span></div>
      <div v-else class="fee">
        <span class="pc-muted" v-if="doctor.nextSlotDate">{{ doctor.nextSlotDate.slice(5) }} {{ text(PERIOD, doctor.nextSlotPeriod) }} · 余 {{ doctor.nextSlotRemain }} 号</span>
        <span class="pc-muted" v-else-if="doctor.bookableRemain === 0">近 7 天约满</span>
        <b>{{ money(doctor.consultationFee) }}</b>
        <span class="pc-muted">到院问诊费</span>
      </div>
    </div>

    <p v-if="!online && clinic" class="pc-muted dep">{{ clinic.name }} · {{ clinicAddress(clinic.address) }} {{ distanceLabel(clinic) }}</p>
    <p v-if="tags.length" class="tags">
      <StatusChip v-for="t in tags" :key="t" tone="plain">{{ t }}</StatusChip>
    </p>

    <footer>
      <span v-if="doctor.reviewCount" class="rate">
        <span class="el-rate el-rate--small is-disabled" role="img" :aria-label="`评分 ${Number(doctor.rating || 0).toFixed(1)}`">
          <span v-for="i in 5" :key="i" class="el-rate__item">
            <span class="el-rate__icon" :class="{ 'is-active': starFill(i) >= 100 }">
              <EntryIcon name="StarFilled" />
              <span v-if="starFill(i) > 0 && starFill(i) < 100" class="el-rate__decimal" :style="{ width: `${starFill(i)}%` }">
                <EntryIcon name="StarFilled" />
              </span>
            </span>
          </span>
        </span>
        <b>{{ Number(doctor.rating || 0).toFixed(1) }}</b>
        <span class="pc-muted">({{ doctor.reviewCount || 0 }} 条评价)</span>
      </span>
      <span v-else class="pc-muted">暂无评价</span>
      <span class="pc-muted">已接诊 {{ doctor.appointmentCount || 0 }} 次</span>
    </footer>
    <div class="action">
      <span class="el-button is-plain" aria-hidden="true">
        <span>查看医生</span>
        <EntryIcon name="ArrowRight" />
      </span>
    </div>
  </article>
</template>

<style scoped>
.doctor { cursor: pointer; display: flex; flex-direction: column; min-width: 0; transition: box-shadow .18s var(--ease); }
/* hover 只在真有指针的设备上生效：触屏点一下会永久停在浮起态 */
@media (hover: hover) and (pointer: fine) {
  .doctor:hover { box-shadow: var(--shadow-card); }
}
.head { display: flex; align-items: center; gap: 12px; }
.id { flex: 1; min-width: 0; }
.line1 { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 16px; }
.line1 b { font-size: 16px; font-weight: 600; }
.dep { margin-top: 5px; line-height: 1.6; overflow-wrap: anywhere; }
.experience { white-space: nowrap; }
.ava, .fee { flex-shrink: 0; }
.fee { text-align: right; display: flex; flex-direction: column; line-height: 1.35; }
.fee b { color: var(--color-ink); font-size: 15px; font-weight: 600; }
.dot {
  font-style: normal; font-size: var(--font-label, 12px); padding: 1px 6px; border-radius: var(--radius-sm);
  background: var(--color-success-soft); color: var(--color-success);
}
.tags { margin: 12px 0 0; display: flex; flex-wrap: wrap; gap: 8px; }
footer {
  margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--color-hairline-soft);
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px;
}
.rate { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.rate b { color: var(--color-ink); }
.tags :deep(.chip) { height: auto; min-height: 24px; white-space: normal; overflow-wrap: anywhere; padding-block: 3px; }
.action { margin-top: auto; padding-top: 12px; }
.action .el-button { width: 100%; justify-content: space-between; color: var(--color-ink); }
.name:hover { text-decoration: underline; text-underline-offset: 4px; }
</style>
