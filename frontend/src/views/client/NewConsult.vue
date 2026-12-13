<script setup lang="ts">
import { usePetDraft } from '@/composables/usePetDraft'
import { useUserStore } from '@/stores/client'
import EmptyState from '@/components/EmptyState.vue'
import LoadFailure from '@/components/LoadFailure.vue'
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import type { DoctorVo, PetVo } from '@/api/types'
import { createConsult, doctorDetail, pets } from '@/api/user'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import ImageUpload from '@/components/ImageUpload.vue'
import PetForm from '@/views/client/components/PetForm.vue'
import PetPicker, { pickAfterLoad } from '@/components/PetPicker.vue'
import StatusChip from '@/components/StatusChip.vue'

const route = useRoute()
const router = useRouter()
const doctorId = Number(route.params.doctorId)
const doctor = ref<DoctorVo | null>(null)
const myPets = ref<PetVo[]>([])
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({
  loading: loader.loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: doctor.value !== null
}))
const busy = ref(false)
const petsFailed = ref(false)
const petOpen = ref(false)

const form = reactive<{ petId: number | null; symptom: string; images: string }>({ petId: Number(route.query.petId) || null, symptom: '', images: '' })

const petSection = ref<HTMLElement>()
const symptom = ref<{ focus: () => void }>()
const invalid = ref('')
const uploadPending = ref(false)
const { draft, shareHistory } = usePetDraft(form, 'consult:' + doctorId, useUserStore().userId)
function petSaved(pet?: PetVo) {
  if (!pet) return void loadPets(true)
  myPets.value = [pet, ...myPets.value.filter(row => row.id !== pet.id)]
  form.petId = pet.id
  petsFailed.value = false
}

async function loadPets(keep = false): Promise<void> {
  try {
    myPets.value = (await pets()) || []
    form.petId = pickAfterLoad(myPets.value, form.petId, keep)
    petsFailed.value = false
  } catch {
    petsFailed.value = true
  }
}

async function submit(): Promise<void> {
  if (uploadPending.value || petsFailed.value || doctor.value?.status !== 1) return
  if (busy.value) return
  if (!form.petId) {
    invalid.value = 'pet'
    petSection.value?.focus()
    return
  }
  if (!form.symptom.trim()) {
    invalid.value = 'symptom'
    symptom.value?.focus()
    return
  }
  busy.value = true
  try {
    const s = await createConsult({
      doctorId,
      petId: form.petId,
      symptom: form.symptom.trim(),
      images: form.images,
      shareHistory: shareHistory.value
    })
    draft.saved()
    ElMessage.success('已发起，等待医生接诊')
    void router.replace(`/consult/${s.id}`)
  } catch {
    // 原因: 请求层已提示失败原因，此处保留表单输入供重试
  } finally {
    busy.value = false
  }
}

function onPetChange(value: unknown): void {
  if (busy.value) return
  invalid.value = ''
  form.petId = typeof value === 'number' ? value : null
}

function onSymptomFocus(event: FocusEvent): void {
  if (event.target instanceof HTMLElement) event.target.scrollIntoView({ block: 'center' })
}

async function load(): Promise<void> {
  const res = await loader.run(() => Promise.all([doctorDetail(doctorId), loadPets(true)]))
  if (res === undefined) return
  const [d] = res
  doctor.value = d
  await draft.start()
  if (!myPets.value.some(p => p.id === form.petId)) form.petId = null
  if (d && d.status !== 1) ElMessage.warning('该医生目前停诊，暂时无法发起图文问诊')
}
onMounted(() => {
  void load()
})

</script>

<template>
  <div class="pc-narrow has-cta">
    <h1 class="pc-title">发起图文问诊</h1>
    <div class="content" :aria-busy="loader.loading.value">
      <LoadFailure v-if="phase === 'failed'" @retry="load" />
      <div v-else-if="phase === 'initial'" class="sk-stack" aria-hidden="true">
        <div class="pc-card sk-row">
          <el-skeleton-item variant="circle" class="sk sk-circle sk-doc-ava" />
          <div class="sk-stack sk-grow">
            <el-skeleton-item class="sk sk-line sk-w-35" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-50" />
          </div>
          <el-skeleton-item class="sk sk-pill sk-free-chip" />
        </div>
        <div class="pc-card sk-card">
          <el-skeleton-item class="sk sk-line sk-w-25" />
          <div class="sk-pet-grid">
            <el-skeleton-item v-for="i in 2" :key="i" class="sk sk-pet-opt" />
          </div>
        </div>
        <div class="pc-card sk-card">
          <el-skeleton-item class="sk sk-line sk-w-35" />
          <el-skeleton-item class="sk sk-area" />
          <el-skeleton-item class="sk sk-line sk-w-25" />
          <el-skeleton-item class="sk sk-upload" />
        </div>
      </div>
      <template v-else-if="doctor">
        <section class="pc-card doc">
          <el-avatar :size="44" :src="$imageUrl(doctor.avatar)" alt="">{{ doctor.name?.[0] }}</el-avatar>
          <div class="d1">
            <b>{{ doctor.name }}</b>
            <span class="pc-muted">{{ doctor.title }} {{ doctor.departmentName }}</span>
          </div>
          <StatusChip tone="success">免费</StatusChip>
        </section>

        <p v-if="doctor.status !== 1" class="field-error" role="alert">医生目前停诊，暂时无法发起问诊</p>
        <section ref="petSection" class="pc-card blk" tabindex="-1">
          <p v-if="invalid === 'pet' && !form.petId" class="field-error" role="alert">请选择问诊宠物</p>
          <LoadFailure v-if="petsFailed"  @retry="loadPets(true)" />
          <PetPicker v-else :model-value="form.petId ?? undefined" :pets="myPets" radio-name="consult-pet" title="问诊宠物" @update:model-value="onPetChange" @add="petOpen = true" />
        </section>

        <section class="pc-card blk">
          <h2 class="bh-t">症状描述<span class="pc-muted required">必填</span></h2>
          <p v-if="invalid === 'symptom' && !form.symptom.trim()" class="field-error" role="alert">请描述症状</p>
          <el-input :disabled="busy || !form.petId" ref="symptom" v-model="form.symptom"  type="textarea" aria-label="症状描述" aria-required="true" :rows="3" maxlength="500" show-word-limit
                    placeholder="何时开始不适？有哪些症状？是否用过药？"
                    @focus="onSymptomFocus" />
          <h2 class="bh-t">患处照片<span class="pc-muted required">选填</span></h2>
          <ImageUpload v-if="form.petId" :key="form.petId" :clinic-id="doctor.clinicId" purpose="CONSULT"
                       @pending="uploadPending = $event" v-model="form.images" :max="6" />
          <p v-else class="pc-muted">先选择宠物，再核对症状和照片。</p>
          <el-checkbox v-model="shareHistory" :disabled="!form.petId || busy">授权本次接诊医生查看该宠物的跨院病历</el-checkbox>
        </section>

        <div class="cta-bar pc-cta-bar">
          <div class="sum">
            <span class="pc-muted">图文问诊</span>
            <b>免费</b>
          </div>
          <el-button type="primary" size="large" class="go" :loading="busy" :disabled="uploadPending || petsFailed || doctor?.status !== 1" @click="submit">发起问诊</el-button>
        </div>

        <PetForm compact v-model="petOpen" @saved="petSaved" />
      </template>
      <EmptyState v-else description="暂无医生信息" />
    </div>
  </div>
</template>

<style scoped>
.field-error { color: var(--color-danger); font-size: 14px; }
.content { min-height: 420px; }
.sk-doc-ava { width: 44px; height: 44px; }
.sk-grow { flex: 1; gap: 6px; }
.sk-free-chip { width: 52px; }
.sk-pet-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.sk-pet-opt { height: 64px; border-radius: var(--radius-sm); }
.sk-area { height: 84px; border-radius: var(--radius-sm); }
.sk-upload { width: 84px; height: 84px; border-radius: var(--radius-sm); }
.doc { display: flex; align-items: center; gap: 12px; }
.d1 { flex: 1; display: flex; flex-direction: column; }
.d1 b { font-size: 16px; font-weight: 600; }
.blk { margin-top: 12px; }
.bh-t { display: block; margin-bottom: 12px; }
.bh-t { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.5; }
.bh-t { margin-bottom: 12px; }

.sub { margin: 16px 0 8px; font-size: var(--font-label); color: var(--color-muted); }

/* sticky CTA 条坐在 tab bar 之上，不是屏幕底部。
   位置、宽度上限与白底投影走公共 .pc-cta-bar；这里留高度与内部排布。 */
.cta-bar {
  height: var(--cta-bar-height);
  display: flex; align-items: center; gap: 12px; padding: 12px 16px;
}
.sum { display: flex; align-items: baseline; gap: 4px; }
.sum b { font-size: 22px; font-weight: 700; }
.cta-bar .go { margin-left: auto; min-width: 144px; }
.d1 { min-width: 0; gap: 4px; overflow-wrap: anywhere; }
.required { margin-left: 8px; font-weight: 400; }

</style>
