<script setup lang="ts">
import { loadWithSavedScroll } from '@/utils/listScroll'
import LoadFailure from '@/components/LoadFailure.vue'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppointmentChanges from './components/AppointmentChanges.vue'
import EntryIcon from '@/components/EntryIcon.vue'
import type { HomeVo } from '@/api/types'
import { doctors, homeData } from '@/api/user'
import ClinicPicker from '@/components/ClinicPicker.vue'
import { clinicId, clinicOrder } from '@/composables/nearby'
import { NOTICE_TYPE, text } from '@/utils/dict'
import { toDate } from '@/utils/format'
import { createViewLoader } from '@/utils/loadingPhase'
import DoctorCard from '@/components/DoctorCard.vue'
import DoctorCardSkeleton from '@/components/DoctorCardSkeleton.vue'
import DeptIcon from '@/components/DeptIcon.vue'

const router = useRouter()
const loader = createViewLoader(true)
const loading = loader.loading
const failed = loader.failed
const searchInput = ref<HTMLInputElement>()
const keyword = ref('')
const showAllDepartments = ref(false)
const data = reactive<HomeVo>({ departments: [], doctors: [], notices: [] })
const visibleDepartments = computed(() => showAllDepartments.value ? data.departments : data.departments.slice(0, 6))
let prefetchConsumed = false
const localDoctors = ref<HomeVo['doctors']>()
const recommended = computed(() => localDoctors.value ?? data.doctors)
const unavailable = ref(false)
const recommending = ref(false)
watch([clinicId, clinicOrder], async ([id, order], _, cleanup) => {
  let stale = false
  cleanup(() => { stale = true })
  unavailable.value = false
  recommending.value = false
  localDoctors.value = undefined
  if (!id && !order.length) return
  localDoctors.value = []
  recommending.value = true
  const params = { pageNum: 1, pageSize: 4, hasSlots: true, clinicId: id, clinicOrder: order }
  try {
    const page = await doctors(params)
    if (!stale) localDoctors.value = page.records
  } catch {
    if (!stale) unavailable.value = true
  } finally {
    if (!stale) recommending.value = false
  }
}, { immediate: true })

function takeHomePrefetch(): Promise<HomeVo | null> | null {
  if (prefetchConsumed || typeof window === 'undefined') return null
  prefetchConsumed = true
  const rec = window.__YUZHUA_HOME_PREFETCH__
  if (!rec) return null
  delete window.__YUZHUA_HOME_PREFETCH__
  if (typeof rec.ts !== 'number' || Date.now() - rec.ts > 30_000 || rec.promise == null) return null
  return rec.promise
}

async function load(usePrefetch = false): Promise<void> {
  const res = await loader.run(async () => {
    let prefetchedData: HomeVo | null = null
    if (usePrefetch) {
      const prefetched = takeHomePrefetch()
      if (prefetched) prefetchedData = await prefetched.catch(() => null)
    }
    return prefetchedData || homeData()
  })
  if (!res) return
  Object.assign(data, { departments: [], doctors: [], notices: [] }, res)
}

function submitSearch(): void {
  const kw = keyword.value.trim()
  void router.push({ path: '/doctors', query: kw ? { keyword: kw } : {} })
}

function clearKeyword(): void {
  keyword.value = ''
  searchInput.value?.focus()
}

onMounted(() => {
  void loadWithSavedScroll(() => load(true))
})
</script>

<template>
  <div class="pc-narrow home">
    <LoadFailure v-if="failed" @retry="load(false)" />
    <AppointmentChanges />
    <section class="hero">
      <div class="hero-heading">
        <h1>为爱宠，找到合适的医生</h1>
        <ClinicPicker compact />
      </div>
      <search>
        <form class="el-input el-input--large el-input-group el-input-group--append" @submit.prevent="submitSearch">
          <div class="el-input__wrapper">
            <span class="el-input__prefix">
              <span class="el-input__prefix-inner">
                <EntryIcon name="Search" />
              </span>
            </span>
            <input
              ref="searchInput" v-model="keyword"
              class="el-input__inner"
              type="search"
              name="q"
              enterkeyhint="search"
              autocorrect="off"
              spellcheck="false"
              placeholder="医生姓名或擅长领域"
              aria-label="搜索医生"
            />
            <span v-if="keyword" class="el-input__suffix">
              <span class="el-input__suffix-inner">
                <button
                  type="button"
                  class="el-input__icon el-input__clear"
                  aria-label="清空搜索"
                  @mousedown.prevent
                  @click="clearKeyword"
                >
                  <EntryIcon name="CircleClose" />
                </button>
              </span>
            </span>
          </div>
          <div class="el-input-group__append">
            <button type="submit" class="el-button">
              <EntryIcon name="Search" />
              <span>搜索</span>
            </button>
          </div>
        </form>
      </search>
    </section>

    <h2 class="pc-section-title">
      就诊科室
      <button v-if="data.departments.length > 6" type="button" class="el-button is-link more"
              :aria-expanded="showAllDepartments" aria-controls="home-departments"
              @click="showAllDepartments = !showAllDepartments">
        <span>{{ showAllDepartments ? '收起科室' : '全部科室' }}</span>
      </button>
    </h2>
    <div id="home-departments" class="depts" :aria-busy="loading">
      <template v-if="loading && !data.departments.length">
        <div v-for="i in 6" :key="`ds-${i}`" class="dept sk-dept" aria-hidden="true">
          <span class="sk sk-ico" />
          <span class="sk sk-nm" />
        </div>
      </template>
      <router-link
        v-for="d in visibleDepartments"
        :key="d.id"
        :to="{ path: '/doctors', query: { departmentId: d.id, name: d.name } }"
        class="dept"
      >
        <span class="ico"><DeptIcon :name="d.icon" :size="26" /></span>
        <span class="nm">{{ d.name }}</span>
      </router-link>
    </div>
    <div v-if="!failed && !loading && !data.departments.length" class="pc-empty">暂无就诊科室</div>

    <div class="quick">
      <router-link to="/me/orders"><EntryIcon name="Tickets" /><span>我的预约</span><EntryIcon name="ArrowRight" class="arrow" /></router-link>
      <router-link to="/consult"><EntryIcon name="ChatDotRound" /><span>在线问诊</span><EntryIcon name="ArrowRight" class="arrow" /></router-link>
    </div>

    <h2 class="pc-section-title">
      推荐医生
      <router-link to="/doctors" class="el-link more">查看全部 →</router-link>
    </h2>
    <div class="doctors" :aria-busy="loading || recommending">
      <DoctorCardSkeleton v-if="(loading || recommending) && !recommended.length" single-column />
      <DoctorCard v-for="d in recommended" :key="d.id" :doctor="d" />
      <div v-if="!failed && !loading && !recommending && !recommended.length" class="pc-empty">{{ unavailable ? '附近推荐加载失败，可查看全部医生' : '暂无出诊医生' }}</div>
    </div>

    <h2 class="pc-section-title">
      公告与养宠科普
      <router-link to="/notices" class="el-link more">更多 →</router-link>
    </h2>
    <div class="notices pc-card" :aria-busy="loading">
      <template v-if="loading && !data.notices.length">
        <div v-for="i in 3" :key="`nt-${i}`" class="notice sk-notice" aria-hidden="true">
          <span class="sk sk-line sk-w-75" />
          <span class="sk sk-line sk-w-35" />
        </div>
      </template>
      <router-link v-for="n in data.notices" :key="n.id" :to="`/notice/${n.id}`" class="notice">
        <span class="tt">
          <em v-if="n.topFlag === 1" class="top">置顶</em>
          {{ n.title }}
        </span>
        <span class="meta">
          <i>{{ text(NOTICE_TYPE, n.type) }}</i>
          <i>{{ toDate(n.publishTime || n.createTime) }}</i>
        </span>
      </router-link>
      <div v-if="!failed && !loading && !data.notices.length" class="pc-empty">暂无公告</div>
    </div>
  </div>
</template>

<style scoped>
/* A 方向：搜索、科室和医生沿同一阅读轴展开。 */
.home { padding: 20px var(--page-margin) 32px; }
.hero { color: var(--color-ink); animation: home-enter .3s var(--ease); }
.hero-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: -6px 0 10px; }
.hero h1 { flex: none; margin: 0; font-size: 23px; font-weight: 700; line-height: 1.4; text-wrap: balance; }
.hero :deep(.el-input__wrapper) { min-height: 48px; border-radius: var(--radius-md) 0 0 var(--radius-md); }
.hero :deep(.el-input-group__append) { padding-inline: 16px; border-radius: 0 var(--radius-md) var(--radius-md) 0; }
.hero :deep(.el-input-group__append .el-button) { transition: transform .15s var(--ease); }
.hero :deep(.el-input-group__append .el-button:active) { transform: scale(.96); }
.depts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px 4px; padding: 8px; background: var(--color-canvas); border-radius: var(--radius-lg); }
.depts:empty { display: none; }
.dept { min-width: 0; min-height: 56px; padding: 6px 2px; border: 0; background: transparent; border-radius: var(--radius-sm); cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; transition: background-color .18s var(--ease), transform .18s var(--ease); }
.ico { display: grid; place-items: center; }
.nm { font-size: 13px; color: var(--color-body); line-height: 1.5; overflow-wrap: anywhere; }
.quick { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 10px; padding: 4px 0 8px; border-bottom: 1px solid var(--color-hairline-soft); }
.quick a { min-width: 0; min-height: 40px; display: flex; align-items: center; gap: 8px; padding: 8px 10px 8px 2px; font-size: 14px; border-radius: var(--radius-xs); transition: background-color .18s var(--ease); }
.quick a + a { border-left: 1px solid var(--color-hairline); padding-left: 16px; }
.quick .el-icon { font-size: 21px; flex-shrink: 0; }
.quick .arrow { margin-left: auto; font-size: 13px; color: var(--color-muted); }
.dept:active { transform: scale(.96); }
/* 焦点沿用 ink：聚焦不是动作，不能每次 Tab 都亮一次主 CTA 的红 */
.dept:focus-visible, .quick a:focus-visible { outline: 2px solid var(--color-ink); outline-offset: 2px; }
@media (hover: hover) and (pointer: fine) {
  .dept:hover, .quick a:hover { background: var(--color-surface-strong); }
}
@keyframes home-enter { from { opacity: .7; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }
@media (prefers-reduced-motion: reduce) {
  .hero { animation: none; }
  .dept, .quick a, .hero :deep(.el-input-group__append .el-button) { transition: none; }
}
@media (max-width: 389px) { .hero h1 { font-size: clamp(18px, 5.6vw, 21px); } }
.more { margin-left: auto; font-size: var(--font-label); font-weight: 400; }
.doctors { display: grid; gap: 12px; }

.notices { padding: 0; border: 0; border-radius: 0; background: transparent; }
.notice {
  display: flex; flex-direction: column; align-items: stretch; justify-content: space-between; gap: 12px;
  padding: 12px 0; border-bottom: 1px solid var(--color-hairline-soft);
}
.notice:last-child { border-bottom: none; }
.tt { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 14px; line-height: 1.65; }
.top {
  font-style: normal; font-size: 12px; color: var(--color-on-primary); background: var(--color-ink);
  border-radius: var(--radius-xs); padding: 1px 4px; margin-right: 4px;
}
.meta { display: flex; justify-content: space-between; gap: 10px; font-size: 13px; color: var(--color-muted); flex-shrink: 0; }
.meta i { font-style: normal; }

.sk-dept { cursor: default; pointer-events: none; min-height: 64.5px; }
.sk-ico { width: 26px; height: 26px; border-radius: var(--radius-sm); }
.sk-nm { width: 38px; height: 14px; }
.sk-notice { pointer-events: none; }

@media (min-width: 560px) {
  .depts { grid-template-columns: repeat(6, minmax(0, 1fr)); }
}
</style>
