<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { InputInstance } from 'element-plus'
import { useRouter } from 'vue-router'
import { clinicToday } from '@/utils/clinicTime'

const props = defineProps<{ menus: { label: string; to: string }[] }>()
const emit = defineEmits<{ close: [] }>()
const router = useRouter()
const keyword = ref('')
const index = ref(0)
const field = ref<InputInstance>()
const initials: Record<string, string> = {
  工作台: 'gzt', 预约管理: 'yygl', 排班管理: 'pbgl', 我的排班: 'wdpb', 医生管理: 'ysgl',
  宠物主人: 'cwzr', 宠物档案: 'cwda', 科室管理: 'ksgl', 病历查询: 'blcx', 评价管理: 'pjgl',
  问诊记录: 'wzjl', 问诊会话: 'wzhh', 公告科普: 'ggkp', 今日待接诊: 'jrdjz', 未回复评价: 'whfpj', 批量排班: 'plpb'
}
const options = computed(() => {
  const actions = [
    { label: '今日待接诊', to: '/admin/appointments?status=0&payStatus=1&day=' + clinicToday() },
    { label: '未回复评价', to: '/admin/reviews?status=1&replied=false' },
    { label: '批量排班', to: '/admin/schedule?batch=1' }
  ].filter(action => props.menus.some(m => m.to === action.to.split('?')[0]))
  const query = keyword.value.trim().toLowerCase()
  return [...actions, ...props.menus].filter(m => (m.label + (initials[m.label] || '')).includes(query))
})
watch(keyword, () => { index.value = 0 })
function step(delta: number) {
  const n = options.value.length
  if (!n) return
  index.value = (index.value + delta + n) % n
  void nextTick(() => document.getElementById('command-' + index.value)?.scrollIntoView({ block: 'nearest' }))
}
function submit(event: Event | KeyboardEvent) {
  if (event instanceof KeyboardEvent && !event.isComposing) go(index.value)
}
function go(i: number) {
  const action = options.value[i]
  if (!action) return
  emit('close')
  void router.push(action.to)
}
</script>
<template>
  <el-dialog :model-value="true" title="快速跳转" width="min(480px, 94vw)" @opened="field?.focus()" @close="emit('close')">
    <el-input ref="field" v-model="keyword" size="large" aria-label="查找功能" placeholder="输入名称或拼音首字母"
           @keydown.down.prevent="step(1)" @keydown.up.prevent="step(-1)" @keydown.enter.prevent="submit" />
    <div class="matches">
      <el-button text class="command" v-for="(item, i) in options" :id="'command-' + i" :key="item.to" :class="{ active: i === index }" @click="go(i)">{{ item.label }}</el-button>
      <p v-if="!options.length">没有匹配的功能</p>
    </div>
  </el-dialog>
</template>
<style scoped>
.matches { max-height: 45vh; overflow-y: auto; margin-top: 10px; }
.matches .command { justify-content: flex-start; width: 100%; height: auto; margin: 0; padding: 12px; color: var(--color-ink); }
.command.active, .command:hover { background: var(--color-primary-soft); }
</style>
