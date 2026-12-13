<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { LoginVo } from '@/api/types'
import { changePassword } from '@/api/admin'
import { useAdminStore } from '@/stores/admin'
import { createViewLoader, resolveViewPhase } from '@/utils/loadingPhase'
import ChangePasswordForm from '@/components/ChangePasswordForm.vue'
import LoadFailure from '@/components/LoadFailure.vue'

const store = useAdminStore()
const router = useRouter()
const me = ref<LoginVo | null>(null)
const loader = createViewLoader(true)
const phase = computed(() => resolveViewPhase({
  loading: loader.loading.value, loadedOnce: loader.loadedOnce.value, failed: loader.failed.value, hasData: me.value !== null
}))

async function load(): Promise<void> {
  const data = await loader.run(() => store.refresh())
  if (data === undefined) return
  me.value = data
}

function logout(): void {
  store.logout()
  void router.replace('/admin/login')
}

onMounted(() => { void load() })
</script>

<template>
  <div class="page">
    <div class="admin-page-heading"><h1>账号设置</h1></div>
    <section class="pc-card" :aria-busy="loader.loading.value">
      <LoadFailure v-if="phase === 'failed'" @retry="load" />
      <div v-else-if="phase === 'initial'" class="sk-card" aria-hidden="true">
        <div class="sk-row">
          <el-skeleton-item variant="circle" class="sk sk-circle sk-profile-ava" />
          <div class="sk-stack sk-grow">
            <el-skeleton-item class="sk sk-line sk-w-35" />
            <el-skeleton-item variant="caption" class="sk sk-line-sm sk-w-25" />
          </div>
        </div>
        <div class="sk-desc-grid">
          <el-skeleton-item v-for="i in (store.isDoctor ? 6 : 4)" :key="i" class="sk sk-desc-cell" />
        </div>
      </div>
      <template v-else>
        <div class="id">
          <el-avatar :size="54" :src="$imageUrl(me?.avatar)" class="ava">{{ me?.name?.[0] }}</el-avatar>
          <div>
            <b class="nm">{{ me?.name }}</b>
            <p class="pc-muted">
              {{ store.isAdmin ? '管理员' : '医生' }}
            </p>
          </div>
        </div>

        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="登录账号">{{ me?.username }}</el-descriptions-item>
          <el-descriptions-item label="账号编号">{{ me?.id }}</el-descriptions-item>
          <el-descriptions-item label="手机号">{{ me?.phone || '—' }}</el-descriptions-item>
          <el-descriptions-item label="邮箱">{{ me?.email || '—' }}</el-descriptions-item>
          <template v-if="store.isDoctor">
            <el-descriptions-item label="医生档案">{{ me?.doctorName || '—' }}</el-descriptions-item>
            <el-descriptions-item label="所属科室">{{ me?.departmentName || '—' }}</el-descriptions-item>
          </template>
        </el-descriptions>
      </template>
    </section>

    <section class="pc-card">
      <h2>修改密码</h2>
      <ChangePasswordForm class="pw" label-position="top" autocomplete :submit-request="changePassword">
        <template #extra>
          <el-button @click="logout">退出登录</el-button>
        </template>
      </ChangePasswordForm>
    </section>
  </div>
</template>

<style scoped>
.page { max-width: 760px; }
.sk-profile-ava { width: 54px; height: 54px; }
.sk-grow { flex: 1; gap: 6px; }
.sk-desc-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.sk-desc-cell { height: 34px; border-radius: var(--radius-xs); }
.id { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
.ava { background: var(--color-primary); color: #fff; font-size: 20px; }
.nm { font-size: 17px; }
.id p { margin: 2px 0 0; font-size: 12px; }
h2 { margin: 0 0 14px; font-size: 15px; }
.pw :deep(.el-form-item) { margin-bottom: 14px; }
.pw { max-width: 340px; }
</style>
