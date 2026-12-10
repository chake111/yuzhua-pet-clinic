# frontend/AGENTS.md

- Vite 在 `generateBundle` 检查首屏入口的所有静态依赖，禁止引入 `element-plus`、`@element-plus/icons-vue` 与 `echarts`。首屏图标使用 `src/components/EntryIcon.vue`，提示使用 `src/utils/toast.ts`。请求由 `src/api/http.ts` 使用原生 `fetch` 和 `AbortController`，全站禁用 `axios`。
- 纯业务规则放入 `src/domain/`，可以导入 API 契约类型。实时连接放入 `src/realtime/`。页面共用的响应式状态和生命周期放入 `src/composables/`。
- 首屏原生控件保留 Element Plus 同名 `.el-*` 类名与 DOM 层级，不改回 `<el-*>` 标签，以复用 `:deep(.el-*)` 样式并保持截图基线，同时避免触发 `unplugin-vue-components` 自动按需导入。
- 样式优先级与中文 locale 由构建层和基础样式维持：`vite.config.ts` 的 `elementPlusLayer()` 将 `element-plus/theme-chalk/*.css` 置入 `@layer element-plus` 并把 `en.mjs` 替换为 `zh-cn.mjs`，首屏基础样式在 `src/styles/entry-el.css` 中直接写入 `@layer element-plus`，非首屏 `ElMessageBox` 统一经 `src/utils/messageBox.ts` 导入；不在 `src/App.vue` 挂载 `<el-config-provider>`。
- 涉及首屏或弱网加载的改动，发布前须基于生产构建产物配合 CDP 限速（250–300ms RTT、10–38.7 KB/s）核验请求时间线，背景见 `docs/adr/0012-frontend-cold-start-and-asset-delivery.md`。
