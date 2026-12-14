<script setup lang="ts">
import { ArrowDown } from '@element-plus/icons-vue'
import { currentDemo, endDemo, roles } from '@/utils/demoPreset'

const demo = currentDemo()

function select(role: keyof typeof roles | 'exit') {
  if (role === 'exit') return endDemo()
  location.assign(roles[role].entry + '?demo=' + role.toLowerCase())
}
</script>

<template>
  <el-dropdown v-if="demo" trigger="click" placement="bottom-end" @command="select">
    <el-button type="primary" plain class="demo-trigger" aria-label="切换体验角色">
      {{ roles[demo.role].label }}体验 · 切换
      <el-icon><ArrowDown /></el-icon>
    </el-button>
    <template #dropdown>
      <el-dropdown-menu>
        <el-dropdown-item disabled>每日重置 · 请使用虚构资料</el-dropdown-item>
        <el-dropdown-item v-for="(item, role) in roles" :key="role" :command="role" :disabled="role === demo.role">
          {{ item.label }}{{ role === demo.role ? '（当前角色）' : '' }}
        </el-dropdown-item>
        <el-dropdown-item divided command="exit">结束体验</el-dropdown-item>
      </el-dropdown-menu>
    </template>
  </el-dropdown>
</template>

<style scoped>
.demo-trigger.el-button { min-height: 38px; gap: 6px; }
</style>
