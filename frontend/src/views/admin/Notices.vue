<script setup lang="ts">
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useRouteQuerySync } from '@/composables/useRouteQuerySync'
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import type { NoticeVo, Schema } from '@/api/types'
import { ElMessageBox } from '@/utils/messageBox'
import { createNotice, noticeDetail, noticePage, noticeStatus, removeNotice, updateNotice } from '@/api/admin'
import { NOTICE_STATUS, NOTICE_TYPE, options, tagType, text } from '@/utils/dict'
import { toDate } from '@/utils/format'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import { buildNoticePayload, validateNoticeDraft } from '@/domain/noticeDraftRules'
import ImageUpload from '@/components/ImageUpload.vue'
import LoadFailure from '@/components/LoadFailure.vue'
import StatusChip from '@/components/StatusChip.vue'

interface NoticeFilterState {
  pageNum: number
  pageSize: number
  type: Schema<'NoticeType'> | null
  status: Schema<'NoticeStatus'> | null
  keyword: string
}

interface NoticeDraft {
  title: string
  cover: string
  summary: string
  content: string
  type: Schema<'NoticeType'>
  topFlag: number
  status: Schema<'NoticeStatus'>
}

const rows = ref<NoticeVo[]>([])
const total = ref(0)
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({ loading: loader.loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: rows.value.length > 0 }))
const q = reactive<NoticeFilterState>({ pageNum: 1, pageSize: 20, type: null, status: null, keyword: '' })
const filters = useRouteQuerySync(q)
// 原因: 翻页与操作刷新沿用已提交筛选快照，避免未点查询的草稿生效
let applied: NoticeFilterState = { ...q }

const open = ref(false)
const editing = ref<NoticeVo | null>(null)
const busy = ref(false)
const blank = (): NoticeDraft => ({ title: '', cover: '', summary: '', content: '', type: 1, topFlag: 0, status: 1 })
const form = ref<NoticeDraft>(blank())

async function load(): Promise<void> {
  filters.sync()
  const page = await loader.run(() =>
    noticePage({
      pageNum: q.pageNum,
      pageSize: q.pageSize,
      type: applied.type ?? undefined,
      status: applied.status ?? undefined,
      keyword: applied.keyword.trim() || undefined
    })
  )
  if (!page) return
  rows.value = page.records
  total.value = page.total
}

function reset() {
  filters.reset()
  search()
}

function search(): void {
  applied = { ...q }
  q.pageNum = 1
  void load()
}

let editSeq = 0
function openCreate(): void {
  editSeq++
  editing.value = null
  form.value = blank()
  open.value = true
}

async function openEdit(row: NoticeVo): Promise<void> {
  if (row.id == null) return
  const seq = ++editSeq
  const detail = await noticeDetail(row.id)
  if (seq !== editSeq) return
  editing.value = row
  const d = blank()
  form.value = {
    title: detail.title ?? d.title,
    cover: detail.cover ?? d.cover,
    summary: detail.summary ?? d.summary,
    content: detail.content ?? d.content,
    type: detail.type ?? d.type,
    topFlag: detail.topFlag ?? d.topFlag,
    status: detail.status ?? d.status
  }
  open.value = true
}

async function submit(): Promise<void> {
  const error = validateNoticeDraft(form.value)
  if (error) {
    ElMessage.warning(error)
    return
  }
  busy.value = true
  try {
    const built = buildNoticePayload(form.value)
    const payload: Schema<'NoticeForm'> = {
      title: (built.title ?? '').trim(),
      cover: built.cover,
      summary: built.summary,
      content: built.content,
      type: form.value.type,
      topFlag: built.topFlag,
      status: form.value.status
    }
    if (editing.value?.id != null) await updateNotice(editing.value.id, payload)
    else await createNotice(payload)
    ElMessage.success('已保存')
    open.value = false
    void load()
  } finally {
    busy.value = false
  }
}

async function setStatus(row: NoticeVo, status: Schema<'NoticeStatus'>): Promise<void> {
  if (row.id == null) return
  await noticeStatus(row.id, status)
  ElMessage.success(`已置为「${text(NOTICE_STATUS, status)}」`)
  void load()
}

const topping = ref<number | null>(null)
async function toggleTop(row: NoticeVo): Promise<void> {
  if (row.id == null || topping.value !== null) return
  topping.value = row.id
  try {
    await changeTop(row)
  } finally {
    topping.value = null
  }
}

async function changeTop(row: NoticeVo): Promise<void> {
  if (row.id == null) return
  // 原因: 更新接口为全量覆盖而列表行不含正文，置顶前须拉取完整详情防清空正文
  const full = await noticeDetail(row.id)
  await updateNotice(row.id, {
    title: (full.title ?? '').trim(),
    cover: full.cover,
    summary: full.summary,
    content: full.content,
    type: full.type ?? 1,
    topFlag: row.topFlag === 1 ? 0 : 1,
    status: full.status
  })
  ElMessage.success(row.topFlag === 1 ? '已取消置顶' : '已置顶')
  void load()
}

async function del(row: NoticeVo): Promise<void> {
  if (row.id == null) return
  const ok = await ElMessageBox.confirm(`删除「${row.title}」？`, '删除公告',
    { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }).then(() => true).catch(() => false)
  if (!ok) return
  await removeNotice(row.id)
  ElMessage.success('已删除')
  void load()
}

onMounted(() => { void load() })
const closeOpen = useDialogDirtyGuard(open, () => [editing.value?.id, form.value])
</script>

<template>
  <div class="page">
    <div class="pc-card filter">
      <el-input @clear="search" v-model="q.keyword" placeholder="搜公告标题" clearable class="w200" :prefix-icon="Search"
                @keyup.enter="search" />
      <el-select @change="search" v-model="q.type" placeholder="全部类型" clearable class="w130">
        <el-option v-for="o in options(NOTICE_TYPE)" :key="o.value" :label="o.label" :value="o.value" />
      </el-select>
      <el-select @change="search" v-model="q.status" placeholder="全部状态" clearable class="w130">
        <el-option v-for="o in options(NOTICE_STATUS)" :key="o.value" :label="o.label" :value="o.value" />
      </el-select>
      <el-button @click="reset">重置</el-button>
      <el-button :loading="loader.loading.value" @click="search">查询</el-button>
      <div class="sp" />
      <el-button type="primary" @click="openCreate">新建内容</el-button>
    </div>

    <div class="pc-card pc-scroll-x" tabindex="0" role="region" aria-labelledby="admin-notices-summary" :aria-busy="loader.loading.value">
      <div id="admin-notices-summary" class="admin-list-summary">
        <b>公告科普</b>
        <el-skeleton-item v-if="phase === 'initial'" class="sk sk-inline" aria-hidden="true" />
        <span v-else-if="phase !== 'failed'">共 {{ total }} 条</span>
      </div>
      <LoadFailure v-if="loader.refreshFailed.value" message="刷新失败，正在显示上次的结果" @retry="load" />
    <LoadFailure v-if="phase === 'failed'" @retry="load" />
      <div v-else :class="{ 'pc-refreshing': phase === 'refreshing' }">
        <el-table :data="rows" :empty-text="phase === 'empty' ? '还没有内容' : ''">
          <template #empty>
            <div v-if="phase === 'initial'" class="sk-table" aria-hidden="true">
              <el-skeleton-item v-for="i in 6" :key="i" class="sk sk-table-row" />
            </div>
            <span v-else-if="phase === 'empty'">还没有内容</span>
          </template>
        <el-table-column label="标题" min-width="240">
          <template #default="{ row }">
            <em v-if="row.topFlag === 1" class="top">置顶</em>
            <b>{{ row.title }}</b>
            <div class="pc-muted sm">{{ row.summary }}</div>
          </template>
        </el-table-column>
        <el-table-column label="类型" width="106">
          <template #default="{ row }">
            <StatusChip tone="plain">{{ text(NOTICE_TYPE, row.type) }}</StatusChip>
          </template>
        </el-table-column>
        <el-table-column label="阅读" width="80" prop="viewCount" />
        <el-table-column label="状态" width="96">
          <template #default="{ row }">
            <StatusChip :tone="tagType(NOTICE_STATUS, row.status)">{{ text(NOTICE_STATUS, row.status) }}</StatusChip>
          </template>
        </el-table-column>
        <el-table-column label="发布/更新" width="112">
          <template #default="{ row }">{{ toDate(row.publishTime || row.createTime) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="240" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openEdit(row as NoticeVo)">编辑</el-button>
            <el-button v-if="row.status !== 1" link type="success" size="small" @click="setStatus(row as NoticeVo, 1)">发布</el-button>
            <el-button v-if="row.status === 1" link type="warning" size="small" @click="setStatus(row as NoticeVo, 2)">下架</el-button>
            <el-button v-if="row.status === 1" link size="small" @click="setStatus(row as NoticeVo, 0)">转草稿</el-button>
            <el-button link size="small" :loading="topping === row.id" @click="toggleTop(row as NoticeVo)">{{ row.topFlag === 1 ? '取消置顶' : '置顶' }}</el-button>
            <el-button link type="danger" size="small" @click="del(row as NoticeVo)">删除</el-button>
          </template>
        </el-table-column>
        </el-table>
      </div>
      <el-pagination v-if="phase !== 'failed' && total > q.pageSize" v-model:current-page="q.pageNum" :page-size="q.pageSize"
                     :total="total" layout="total, prev, pager, next" background small class="pager" @current-change="load" />
    </div>

    <el-dialog :close-on-click-modal="false" v-model="open" :before-close="closeOpen" :title="editing ? '编辑内容' : '新建内容'" width="min(720px, 96vw)" top="5vh">
      <el-form :model="form" label-width="72px">
        <el-form-item label="标题" required><el-input v-model="form.title" maxlength="60" show-word-limit /></el-form-item>
        <el-row :gutter="12">
          <el-col :span="8">
            <el-form-item label="类型">
              <el-select v-model="form.type" class="full">
                <el-option v-for="o in options(NOTICE_TYPE)" :key="o.value" :label="o.label" :value="o.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="状态">
              <el-select v-model="form.status" class="full">
                <el-option v-for="o in options(NOTICE_STATUS)" :key="o.value" :label="o.label" :value="o.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="置顶"><el-switch v-model="form.topFlag" :active-value="1" :inactive-value="0" /></el-form-item>
          </el-col>
        </el-row>
        <el-form-item label="封面">
          <ImageUpload purpose="NOTICE" v-model="form.cover" :max="1" kind="admin" />
        </el-form-item>
        <el-form-item label="摘要"><el-input v-model="form.summary" type="textarea" :rows="2" maxlength="120" show-word-limit /></el-form-item>
        <el-form-item label="正文" :required="form.status === 1">
          <el-input v-model="form.content" type="textarea" :rows="10" maxlength="4000" show-word-limit
                    placeholder="请输入正文" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="closeOpen">取消</el-button>
        <el-button type="primary" :loading="busy" @click="submit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.sp { flex: 1; }
.w130 { width: 130px; }
.w200 { width: 200px; }
.top { font-style: normal; font-size: 11px; color: #fff; background: var(--color-warning); border-radius: 4px; padding: 1px 5px; margin-right: 6px; }
.sm { font-size: 12px; margin-top: 3px; }
.full { width: 100%; }
:deep(.el-table__empty-text:has(.sk-table)) { width: 100%; padding: 0 12px; line-height: normal; }
</style>
