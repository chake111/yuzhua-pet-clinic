<script setup lang="ts">
withDefaults(defineProps<{
  shell?: boolean
  kind?: 'client' | 'admin'
}>(), {
  shell: false,
  kind: 'client'
})

const bubbles = [
  { mine: false, meta: 'w-meta-a', bubble: 'w-bub-lg', tall: true },
  { mine: true, meta: 'w-meta-b', bubble: 'w-bub-md', tall: false },
  { mine: false, meta: 'w-meta-a', bubble: 'w-bub-md', tall: true },
  { mine: true, meta: 'w-meta-b', bubble: 'w-bub-sm', tall: false }
] as const
</script>

<template>
  <div v-if="shell" class="room focus-room" :class="kind === 'admin' ? 'doctor-room' : 'client-room'" aria-hidden="true">
    <div class="box">
      <div class="chat-sk">
        <div v-for="(item, index) in bubbles" :key="index" class="chat-sk-row" :class="{ 'is-mine': item.mine }">
          <el-skeleton-item class="sk chat-sk-meta" :class="item.meta" />
          <el-skeleton-item class="sk chat-sk-bubble" :class="[item.bubble, { 'is-tall': item.tall }]" />
        </div>
      </div>
    </div>
    <div class="editor">
      <div class="sk-composer">
        <el-skeleton-item class="sk sk-input" />
        <div class="sk-tools">
          <el-skeleton-item class="sk sk-tool" />
          <el-skeleton-item v-if="kind === 'admin'" class="sk sk-tool" />
          <el-skeleton-item class="sk sk-send" />
        </div>
      </div>
    </div>
  </div>
  <div v-else class="chat-sk" aria-hidden="true">
    <div v-for="(item, index) in bubbles" :key="index" class="chat-sk-row" :class="{ 'is-mine': item.mine }">
      <el-skeleton-item class="sk chat-sk-meta" :class="item.meta" />
      <el-skeleton-item class="sk chat-sk-bubble" :class="[item.bubble, { 'is-tall': item.tall }]" />
    </div>
  </div>
</template>

<style scoped>
.room { display: flex; flex-direction: column; min-height: 0; min-width: 0; flex: 1; }
.box {
  flex: 1; min-height: 0; overflow: hidden; background: var(--color-canvas);
  padding: 20px max(20px, calc((100% - 820px) / 2));
}
.editor {
  flex-shrink: 0; width: min(100%, 900px); margin-inline: auto;
  padding: 12px 20px max(12px, env(safe-area-inset-bottom)); background: var(--color-canvas);
}
.sk-composer {
  padding: 18px 20px 14px; border: 1px solid var(--color-hairline);
  border-radius: 24px; box-shadow: 0 3px 10px rgb(0 0 0 / 3%);
}
.sk-input { width: 46%; height: 18px; margin-bottom: 36px; }
.sk-tools { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
.sk-tool { width: 72px; height: 32px; border-radius: var(--radius-full); }
.sk-send { margin-left: auto; width: 36px; height: 36px; border-radius: var(--radius-full); }
.chat-sk { display: flex; flex-direction: column; gap: 28px; pointer-events: none; }
.chat-sk-row { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.chat-sk-row.is-mine { align-items: flex-end; }
.sk {
  display: block; background: var(--color-surface-strong); border-radius: var(--radius-xs);
  animation: sk-pulse 1.4s var(--ease) 300ms infinite;
}
.chat-sk-meta { height: 12px; }
.w-meta-a { width: 96px; }
.w-meta-b { width: 116px; }
.chat-sk-bubble { height: 54px; border-radius: var(--radius-md); }
.chat-sk-bubble.is-tall { height: 82px; }
.w-bub-lg { width: min(74%, 440px); }
.w-bub-md { width: min(62%, 360px); }
.w-bub-sm { width: min(46%, 240px); }
@keyframes sk-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: .45; }
}
@media (max-width: 700px) {
  .box { padding: 16px 6px; }
  .editor { padding: 8px 0 max(8px, env(safe-area-inset-bottom)); }
  .sk-composer { padding: 14px; border-radius: 20px; }
  .client-room .box { padding-inline: 16px; }
  .client-room .editor { padding-inline: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .sk { animation: none; }
}
</style>
