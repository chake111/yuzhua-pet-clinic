<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { catalogClinics, catalogServices, updateServices } from '@/api/catalog'
import type { Schema } from '@/api/types'
import { useAdminStore } from '@/stores/admin'

const staff = useAdminStore()
const clinics = ref<Schema<'Clinic'>[]>([])
const items = ref<Schema<'Item'>[]>([])
const allowed = computed(() => clinics.value.filter(c => !staff.user?.clinicId || c.id === staff.user.clinicId))
const busy = ref(false)
const open = ref(false)
async function load() {
  busy.value = true
  try {
    const [sites, services] = await Promise.all([catalogClinics(), catalogServices()])
    clinics.value = sites
    items.value = services
    open.value = true
  } finally {
    busy.value = false
  }
}
async function save(clinic: Schema<'Clinic'>) {
  busy.value = true
  try {
    await updateServices(clinic.id, clinic.serviceItemIds)
    ElMessage.success(clinic.name + '的服务项目已更新')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <el-button size="small" :disabled="busy" @click="load">院区服务</el-button>
  <el-dialog v-model="open" title="院区服务" width="min(90vw,540px)" append-to-body>
    <section v-for="clinic in allowed" :key="clinic.id" class="clinic-items">
      <strong>{{ clinic.name }}</strong>
      <el-checkbox-group v-model="clinic.serviceItemIds" :aria-label="clinic.name + '服务项目'">
        <el-checkbox v-for="item in items" :key="item.id" :value="item.id">{{ item.name }}</el-checkbox>
      </el-checkbox-group>
      <el-button type="primary" size="small" :disabled="busy" @click="save(clinic)">保存{{ clinic.name }}服务</el-button>
    </section>
  </el-dialog>
</template>

<style scoped>
.clinic-items { padding: 12px 0; border-top: 1px solid var(--el-border-color-lighter); }
.clinic-items .el-checkbox-group { margin: 8px 0; }
</style>
