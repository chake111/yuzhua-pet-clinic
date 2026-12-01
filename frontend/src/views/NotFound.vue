<script setup lang="ts">
</script>

<template>
  <main id="main-content" class="pc-narrow lost" tabindex="-1">
    <h1 class="big">404</h1>
    <p>页面不存在或已失效</p>
    <router-link to="/" custom v-slot="{ href, navigate }">
      <el-button tag="a" :href="href" type="primary" @click="navigate">回到首页</el-button>
    </router-link>
    <p class="pc-muted">
      后台入口：<router-link to="/admin" class="lnk">/admin</router-link>
    </p>
  </main>
</template>

<style scoped>
.lost {
  padding-top: 64px;
  text-align: center;
}

.big {
  margin: 0;
  font-size: 64px;
  font-weight: 800;
  letter-spacing: 2px;
  color: var(--color-primary-soft);
  text-shadow: 0 2px 0 var(--color-primary-disabled);
}

.lnk {
  color: var(--color-ink);
  text-decoration: underline;
}
</style>
