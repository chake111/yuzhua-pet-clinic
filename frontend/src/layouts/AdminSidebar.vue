<script setup lang="ts">
import { computed } from 'vue'
import type { MenuItem } from './adminMenus'
import brandLogo from '@/assets/logo.svg'
import { BRAND } from '@/brand.ts'
import { useAdminStore } from '@/stores/admin'

const { menus } = defineProps<{ menus: MenuItem[]; collapsed?: boolean; active: string }>()
defineEmits<{ select: [] }>()
const store = useAdminStore()
const unread = computed(() => store.unread)
const groups = computed(() => [
  { label: '概览', paths: ['dashboard'] },
  { label: '日常业务', paths: ['appointments', 'schedule', 'my-schedule', 'records', 'reviews', 'consult-records', 'consult'] },
  { label: '档案管理', paths: ['doctors', 'users', 'pets', 'departments'] },
  { label: '内容管理', paths: ['notices'] }
].map((g) => ({
  ...g,
  items: g.paths
    .map((p) => menus.find((m) => m.to === `/admin/${p}`))
    .filter((m): m is MenuItem => Boolean(m))
})).filter((g) => g.items.length))
</script>

<template>
  <aside class="side" :class="{ tight: collapsed }">
    <div class="brand">
      <img class="brand-logo" :src="brandLogo" width="32" height="32" :alt="collapsed ? BRAND.name : ''" />
      <span v-if="!collapsed">{{ BRAND.name }}<small>院务工作台</small></span>
    </div>
    <nav aria-label="后台导航">
      <el-menu :default-active="active" :collapse="collapsed" :collapse-transition="false" router @select="$emit('select')">
        <template v-for="group in groups" :key="group.label">
          <div v-if="!collapsed" class="nav-group">{{ group.label }}</div>
          <el-menu-item v-for="m in group.items" :key="m.to" :index="m.to">
            <el-icon>
              <component :is="m.icon" />
              <el-badge v-if="collapsed && m.badge && (unread || store.pending)" is-dot class="unread-dot" aria-label="有未读问诊" />
            </el-icon>
            <template #title>
              <span>{{ m.label }}</span>
              <em v-if="m.badge && store.pending" class="pending-count" :aria-label="store.pending + ' 场待接诊'">待 {{ store.pending }}</em>
              <el-badge v-if="m.badge && unread" :aria-label="unread + ' 场未读'" class="dot" :value="unread" :max="99" />
            </template>
          </el-menu-item>
        </template>
      </el-menu>
    </nav>
  </aside>
</template>

<style scoped>
.side {
  width: 216px;
  flex: none;
  background: #ffffff;
  border-right: 1px solid var(--color-hairline-soft);
  transition: width .18s ease;
}

.side.tight {
  width: 64px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 15px 16px;
  color: var(--color-ink);
  font-size: 16px;
  font-weight: 700;
  letter-spacing: .3px;
  white-space: nowrap;
  overflow: hidden;
}

/* 导航以中性色为主，品牌色标记当前位置。 */
.side :deep(.el-menu) {
  --el-menu-bg-color: #ffffff;
  --el-menu-text-color: #555555;
  --el-menu-hover-bg-color: #f7f7f7;
  --el-menu-active-color: var(--color-primary-active);
  border-right: 0;
}

.side :deep(.el-menu-item.is-active) {
  background: var(--color-primary-soft);
  border-radius: 8px;
  font-weight: 600;
}

.dot { margin-left: 8px; line-height: 1; }
.dot :deep(.el-badge__content) { background: var(--color-warning); }

.side { position: sticky; top: 0; height: 100dvh; overflow-y: auto; }
.brand { min-height: 76px; }
.brand small { display: block; margin-top: 4px; font-size: 12px; font-weight: 400; color: var(--color-muted); }
.brand-logo { display: block; flex: none; width: 32px; height: 32px; }
.nav-group { padding: 20px 20px 8px; color: var(--color-muted); font-size: 12px; }
.side :deep(.el-menu-item) { height: 42px; line-height: 42px; margin: 3px 10px; border-radius: 8px; }
.side.tight :deep(.el-menu-item) { margin: 3px 0; }
@media (prefers-reduced-motion: reduce) { .side { transition: none; } }
.unread-dot { position: absolute; inset: -3px -3px auto auto; line-height: 1; }
.unread-dot :deep(.el-badge__content) { background: var(--color-action); }
.pending-count { margin-left: 6px; font-size: 12px; font-style: normal; color: var(--color-muted); }
@media (max-width: 767px) { .side { width: 100%; } }
</style>
