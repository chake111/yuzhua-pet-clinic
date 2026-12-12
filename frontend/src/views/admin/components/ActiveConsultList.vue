<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { consultSessions } from '@/api/admin'
import type { ConsultSessionVo } from '@/api/types'
import { useAdminStore } from '@/stores/admin'
const route = useRoute()
const store = useAdminStore()
const rows = ref<ConsultSessionVo[]>([])
const failed = ref(false)
const busy = ref(false)
const more = ref(false)
const pageSize = 50
let pagesShown = 1
async function group(status: 0 | 1) {
  const first = await consultSessions({ status, pageNum: 1, pageSize })
  const records = [...first.records]
  for (let pageNum = 2; pageNum <= pagesShown && records.length < first.total; pageNum++) {
    const next = await consultSessions({ status, pageNum, pageSize })
    if (!next.records.length) break
    records.push(...next.records)
  }
  return { records, more: first.total > records.length }
}
let seq = 0
async function load() {
  if (document.hidden) return
  const token = ++seq
  busy.value = true
  try {
    const pages = await Promise.all([group(0), group(1)])
    if (seq !== token) return
    const records = pages.flatMap(page => page.records)
    rows.value = [...new Map(records.map(row => [row.id, row])).values()]
    more.value = pages.some(page => page.more)
    failed.value = false
  } catch {
    if (seq === token) failed.value = true
  } finally {
    if (seq === token) busy.value = false
  }
}
function refresh() {
  void store.refreshUnread().catch(() => {})
  void load()
}
function showMore() {
  pagesShown++
  void load()
}
const onVisibility = () => { void load() }
let timer: ReturnType<typeof setInterval>
watch(() => [route.path, store.unread, store.pending], load)
onMounted(() => {
  void load()
  timer = setInterval(load, 30000)
  document.addEventListener('visibilitychange', onVisibility)
})
onBeforeUnmount(() => {
  seq++
  clearInterval(timer)
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>
<template>
  <nav class="sessions" aria-label="切换问诊">
    <div class="session-head">
      <router-link to="/admin/consult">全部问诊 · 待接诊 {{ store.pending }} · 未读 {{ store.unread }}</router-link>
      <el-button link aria-label="刷新问诊列表" :loading="busy" @click="refresh">刷新</el-button>
    </div>
    <el-button v-if="failed" link @click="load">刷新失败，点击重试</el-button>
    <router-link v-for="row in rows" :key="row.id" :to="'/admin/consult/' + row.id">
      <b>{{ row.petName }}</b> · {{ row.userNickname }}
      <span v-if="row.myUnread">{{ row.myUnread }} 条未读</span>
      <small>{{ row.status === 0 ? '待接诊' : '进行中' }} · {{ row.symptom }}</small>
    </router-link>
    <el-button v-if="more" link :disabled="busy" @click="showMore">加载更多会话</el-button>
  </nav>
</template>
<style scoped>
.sessions { flex: 0 0 280px; border-right: 1px solid var(--color-hairline); height: calc(100dvh - 84px); overflow: auto; }
.sessions a { display: block; padding: 18px 14px; border-bottom: 1px solid var(--color-hairline); font-size: 14px; }
.sessions a:hover, .sessions .router-link-active { background: var(--color-primary-soft); }
.session-head { display: flex; align-items: center; justify-content: space-between; padding-right: 12px; border-bottom: 1px solid var(--color-hairline); }
.session-head a { border: 0; }
.sessions > a > span { float: right; color: var(--color-danger); }
.sessions small { display: block; margin-top: 8px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; width: 238px; }
</style>
