# frontend/AGENTS.md

- 首屏直达路径禁止静态导入 `element-plus`、`@element-plus/icons-vue`、`echarts` 与 `axios`（见 `eslint.config.js`）；新增挂在首屏路由的组件须同步加入 `eslint.config.js` 的首屏受限列表（`ENTRY_COMPONENTS` 等），图标使用 `src/components/EntryIcon.vue`、提示使用 `src/utils/toast.ts`、请求使用 `src/api/http.ts` 的原生 `fetch` + `AbortController`。
- 首屏原生控件保留 Element Plus 同名 `.el-*` 类名与 DOM 层级，不改回 `<el-*>` 标签，以复用 `:deep(.el-*)` 样式并保持截图基线，同时避免触发 `unplugin-vue-components` 自动按需导入。
- 样式优先级与中文 locale 由构建层和基础样式维持：`vite.config.ts` 的 `elementPlusLayer()` 将 `element-plus/theme-chalk/*.css` 置入 `@layer element-plus` 并把 `en.mjs` 替换为 `zh-cn.mjs`，首屏基础样式在 `src/styles/entry-el.css` 中直接写入 `@layer element-plus`，非首屏 `ElMessageBox` 统一经 `src/utils/messageBox.ts` 导入；不在 `src/App.vue` 挂载 `<el-config-provider>`。
- 涉及首屏或弱网加载的改动，发布前须基于生产构建产物配合 CDP 限速（250–300ms RTT、10–38.7 KB/s）核验请求时间线，背景见 `docs/adr/0012-frontend-cold-start-and-asset-delivery.md`。
