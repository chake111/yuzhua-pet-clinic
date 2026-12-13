<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Check, Close, Filter, Search } from '@element-plus/icons-vue'
import type { ButtonInstance } from 'element-plus'
import type { DepartmentVo } from '@/api/types'
import { listServices, type ServiceItem } from '@/composables/nearby'
import type { DoctorFilters } from '@/domain/doctorSearch'
import { addClinicDays, clinicToday } from '@/utils/clinicTime'
import { options, PERIOD, text } from '@/utils/dict'
import { dayLabel } from '@/utils/format'

const { filters, departments, online, resultCount } = defineProps<{
  filters: Readonly<DoctorFilters>
  departments: DepartmentVo[]
  online: boolean
  resultCount?: number
}>()
const keyword = defineModel<string>('keyword', { required: true })
const emit = defineEmits<{ apply: [changes?: Partial<DoctorFilters>] }>()

const sortOptions = [
  { value: '', label: '综合' },
  { value: 'fee_asc', label: '挂号费 ↑' },
  { value: 'rating', label: '评分' },
  { value: 'appointment', label: '接诊量' }
].filter(option => !online || option.value !== 'fee_asc')
const departmentOptions = computed(() =>
  departments.filter((item): item is DepartmentVo & { id: number } => typeof item.id === 'number')
)
const availabilitySelected = computed(() => online ? filters.onlineOnly : filters.hasSlots)
const expanded = ref(false)
const filterButton = ref<ButtonInstance>()

const today = clinicToday()
const quickDates = [
  { value: '', label: '不限' },
  { value: today, label: '今天' },
  { value: addClinicDays(today, 1), label: '明天' }
]
const laterDates = Array.from({ length: 28 }, (_, i) => addClinicDays(today, i + 2))
const otherDate = computed(() => laterDates.includes(filters.date) ? filters.date : '')
const periods = options(PERIOD)
const services = ref<ServiceItem[]>([])
const serviceFailed = ref(false)

async function fetchServices() {
  serviceFailed.value = false
  try {
    services.value = await listServices()
  } catch {
    serviceFailed.value = true
  }
}
onMounted(() => {
  if (!online) void fetchServices()
})

function onEscape(event: KeyboardEvent) {
  if (event.target instanceof Element && event.target.matches('[role="combobox"][aria-expanded="true"]')) return
  if (expanded.value) closeFilters()
}

function closeFilters() {
  expanded.value = false
  filterButton.value?.ref?.focus({ preventScroll: true })
}

function toggleAvailability() {
  emit('apply', online
    ? { onlineOnly: !filters.onlineOnly }
    : { hasSlots: !filters.hasSlots, date: '', period: undefined })
}

function selectService(serviceItemId?: number) {
  emit('apply', { serviceItemId })
}

function selectTime(date: string, period?: number) {
  emit('apply', { date, period, hasSlots: false })
}

function clearFilters() {
  emit('apply', { departmentId: undefined, serviceItemId: undefined, date: '', period: undefined, hasSlots: false })
}

interface AppliedFilter {
  key: keyof DoctorFilters
  label: string
  prefix?: string
  remove: () => void
}

const appliedFilters = computed(() => {
  const { serviceItemId, date, period } = filters
  const tags: AppliedFilter[] = []
  if (serviceItemId) {
    const label = services.value.find(item => item.id === serviceItemId)?.name || '已选服务'
    tags.push({ key: 'serviceItemId', label, remove: () => selectService() })
  }
  if (date) {
    tags.push({ key: 'date', label: dayLabel(date), remove: () => selectTime('', period) })
  }
  if (period) {
    tags.push({ key: 'period', label: text(PERIOD, period), prefix: date ? '' : '近7天', remove: () => selectTime(date) })
  }
  return tags
})
</script>

<template>
  <div class="filter" @keydown.esc.capture="onEscape">
    <el-input v-model="keyword" placeholder="姓名 / 擅长领域 / 职称" aria-label="搜索医生" clearable :prefix-icon="Search"
              @keyup.enter="emit('apply')" @clear="emit('apply')">
      <template #append><el-button @click="emit('apply')">搜索</el-button></template>
    </el-input>
    <el-radio-group class="sorting" name="doctor-sort" aria-label="医生排序" :model-value="filters.sort"
                    @update:model-value="emit('apply', { sort: String($event) })">
      <el-radio v-for="item in sortOptions" :key="item.value" :value="item.value">
        <span>{{ item.label }}</span>
      </el-radio>
    </el-radio-group>
    <div class="quick-filters">
      <el-select :model-value="filters.departmentId" placeholder="全部科室" clearable aria-label="按科室筛选"
                 :class="{ selected: filters.departmentId }" @change="emit('apply', { departmentId: $event })">
        <el-option v-for="d in departmentOptions" :key="d.id" :label="d.name" :value="d.id" />
      </el-select>
      <el-button class="choice" :aria-pressed="availabilitySelected" @click="toggleAvailability">
        <el-icon v-if="availabilitySelected" aria-hidden="true"><Check /></el-icon>
        {{ online ? '仅看在线' : '近7天有号' }}
      </el-button>
      <el-button v-if="!online" ref="filterButton" class="choice more" aria-controls="visit-filters"
              :aria-expanded="expanded" :class="{ selected: appliedFilters.length }" @click="expanded = !expanded">
        <el-icon aria-hidden="true"><Filter /></el-icon>筛选<span v-if="appliedFilters.length" class="count">{{ appliedFilters.length }}</span>
      </el-button>
    </div>
    <template v-if="!online">
      <section v-show="expanded" id="visit-filters" class="more-panel" aria-label="就诊筛选">
        <div class="options" role="group" aria-label="服务项目">
          <strong>服务项目</strong>
          <el-button :aria-pressed="!filters.serviceItemId" @click="selectService()">不限</el-button>
          <el-button v-for="item in services" :key="item.id" :aria-pressed="filters.serviceItemId === item.id"
                  @click="selectService(item.id)">{{ item.name }}</el-button>
          <el-button v-if="serviceFailed" @click="fetchServices">重新加载项目</el-button>
        </div>
        <div class="options" role="group" aria-label="就诊日期">
          <strong>就诊日期</strong>
          <el-button v-for="day in quickDates" :key="day.value" :aria-pressed="filters.date === day.value"
                  @click="selectTime(day.value, filters.period)">{{ day.label }}</el-button>
          <el-select aria-label="选择其他就诊日期" :model-value="otherDate" placeholder="其他日期"
                     :class="{ selected: otherDate }" @change="selectTime($event, filters.period)">
            <el-option v-for="day in laterDates" :key="day" :value="day" :label="dayLabel(day)" />
          </el-select>
        </div>
        <div class="options" role="group" aria-label="就诊时段">
          <strong>就诊时段</strong>
          <el-button :aria-pressed="!filters.period" @click="selectTime(filters.date)">全天</el-button>
          <el-button v-for="slot in periods" :key="slot.value" :aria-pressed="filters.period === slot.value"
                  @click="selectTime(filters.date, slot.value)">{{ slot.label }}</el-button>
        </div>
        <div class="filter-actions">
          <el-button @click="clearFilters">重置筛选</el-button>
          <el-button class="finish" @click="closeFilters">
            查看结果<span v-if="resultCount !== undefined">（{{ resultCount }}）</span>
          </el-button>
        </div>
      </section>
      <div v-if="appliedFilters.length && !expanded" class="applied" role="group" aria-label="已选条件">
        <el-button v-for="tag in appliedFilters" :key="tag.key" :aria-label="'移除' + tag.label" @click="tag.remove">
          {{ tag.prefix }}{{ tag.label }}<el-icon aria-hidden="true"><Close /></el-icon>
        </el-button>
        <el-button class="clear" @click="clearFilters">重置筛选</el-button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.filter { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; align-items: center; }
.filter > .el-input, .more-panel, .applied { grid-column: 1 / -1; }
.filter :deep(.el-input__wrapper) { border-radius: var(--radius-md) 0 0 var(--radius-md); }
.filter :deep(.el-input-group__append) { border-radius: 0 var(--radius-md) var(--radius-md) 0; padding-inline: 20px; }
.sorting, .quick-filters, .options, .filter-actions, .applied { display: flex; align-items: center; gap: 8px; }
.sorting { justify-content: space-between; max-width: 300px; gap: 0; }
.sorting .el-radio { height: auto; margin: 0; }
.sorting :deep(.el-radio__label) { padding: 0; }
.sorting :deep(.el-radio__input) { position: absolute; inset: 0; opacity: 0; }
.sorting :deep(.el-radio__original) { width: 100%; height: 100%; z-index: 1; cursor: pointer; }
.sorting span { display: grid; min-height: 44px; min-width: 44px; padding: 0 4px; place-items: center; color: var(--color-muted); }
.sorting .is-checked span { color: var(--color-ink); font-weight: 700; }
.sorting span::after {
  content: '';
  position: absolute;
  bottom: 2px;
  width: 20px;
  height: 3px;
  border-radius: var(--radius-full);
  transition: background-color .18s var(--ease);
}
.sorting .is-checked span::after { background-color: currentColor; }
.sorting .el-radio:has(input:focus-visible) span { outline: 2px solid var(--color-ink); border-radius: var(--radius-sm); }
.filter :where(.quick-filters, .more-panel, .applied) .el-button,
.options :deep(.el-select__wrapper) {
  margin-left: 0;
  display: inline-flex;
  gap: 5px;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0 12px;
  font: inherit;
  color: var(--color-ink);
  cursor: pointer;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-md);
  background: var(--color-canvas);
}
.filter :deep(.el-button > span) { gap: 5px; }
.filter .choice .el-icon, .applied .el-icon { font-size: 16px; }
.quick-filters .el-select { width: 124px; min-width: 0; }
.quick-filters :deep(.el-select__wrapper) {
  min-height: 44px;
  padding-inline: 12px;
  border-radius: var(--radius-md);
  box-shadow: none;
  background: var(--color-canvas);
  border: 1px solid var(--color-hairline);
}
.quick-filters :deep(.el-select__placeholder) { color: var(--color-ink); }
.quick-filters :deep(.el-select__wrapper.is-focused),
.quick-filters :deep(.selected .el-select__wrapper),
.filter .choice.selected {
  border-color: var(--color-ink);
}
.filter .choice {
  white-space: nowrap;
  transition: background-color .18s var(--ease), border-color .18s var(--ease), color .18s var(--ease);
}
.more .count {
  min-width: 18px;
  border-radius: var(--radius-full);
  font-size: 12px;
  line-height: 18px;
  background: var(--color-ink);
  color: var(--color-on-primary);
}
.more[aria-expanded="true"] .count { background: var(--color-canvas); color: var(--color-ink); }
.filter .choice[aria-pressed="true"],
.filter .choice[aria-expanded="true"],
.filter .options [aria-pressed="true"],
.options .selected :deep(.el-select__wrapper),
.filter .finish {
  background: var(--color-ink);
  color: var(--color-on-primary);
  border-color: var(--color-ink);
}
.more-panel {
  background: var(--color-canvas);
  padding: 16px;
  border: 1px solid var(--color-hairline-soft);
  border-radius: var(--radius-lg);
}
.options, .applied { flex-wrap: wrap; }
.options + .options { margin-top: 12px; }
.options strong { width: 72px; }
.options .el-button, .options :deep(.el-select__wrapper) { background: var(--color-surface-soft); border-color: transparent; border-radius: var(--radius-sm); }
.options .el-select { width: 150px; max-width: 100%; }
.options :deep(.el-select__wrapper) { display: flex; width: 100%; box-shadow: none; padding-inline: 8px; }
.options :deep(.el-select__placeholder), .options :deep(.el-select__caret) { color: inherit; }
.options :deep(.el-select__wrapper.is-focused) { border-color: var(--color-ink); }
.filter-actions { justify-content: flex-end; padding-top: 12px; margin-top: 16px; border-top: 1px solid var(--color-hairline-soft); }
.filter .applied .el-button { font-size: var(--font-meta); padding-inline: 10px; }
.filter .applied .clear { background: transparent; border-color: transparent; color: var(--color-muted); }
@media (hover: hover) {
  .filter :where(.quick-filters, .more-panel, .applied) button:hover, .options :deep(.el-select__wrapper:hover) { border-color: var(--color-ink); }
  .sorting label:hover span { color: var(--color-ink); }
}
@media (max-width: 639px) {
  .filter { grid-template-columns: minmax(0, 1fr); row-gap: 8px; }
  .sorting { max-width: none; }
  .quick-filters .el-select { flex: 1; }
  .quick-filters .choice { flex: 0 0 auto; }
  .more-panel { padding: 12px; }
  .options strong { width: 100%; }
  .filter-actions button { flex: 1; }
}
@media (max-width: 419px) {
  .quick-filters, .options { gap: 6px; }
  .filter .quick-filters .choice, .filter .options .el-button { padding-inline: 8px; }
  .quick-filters :deep(.el-select__wrapper) { padding-inline: 8px; }
}
@media (max-width: 359px) {
  .filter .quick-filters .choice { font-size: var(--font-meta); padding-inline: 6px; }
  .quick-filters .choice[aria-pressed="true"] .el-icon { display: none; }
  .options .el-select:not(.selected) { width: 104px; }
  .filter .options .el-button { padding-inline: 6px; }
  .options { gap: 4px; }
}
@media (max-width: 309px) {
  .quick-filters { flex-wrap: wrap; }
  .quick-filters .el-select { flex-basis: 100%; }
  .quick-filters .choice { flex-grow: 1; }
  .sorting span { padding: 0; font-size: var(--font-meta); }
}
</style>
