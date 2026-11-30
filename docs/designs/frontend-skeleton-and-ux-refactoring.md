# 愈爪前端加载态骨架屏重构设计方案

*   **Author:** chake111
*   **Status:** Proposed
*   **Date:** 2026-11-29
*   **Codebase Baseline:** `main` `71bf8a7`（PR `#37` `stage/pr-5b` 与 PR `#38` `stage/pr-5c` 已合入，全量 `.vue` 已迁至 `<script setup lang="ts">`，`git grep -L 'lang="ts"' -- 'frontend/src/**/*.vue'` 输出为空）
*   **Depends on:** [code-quality-guardrails.md](code-quality-guardrails.md)
*   **References:** [frontend-cold-start-optimization.md](frontend-cold-start-optimization.md)、[design.md](../design.md)、[AGENTS.md](../../AGENTS.md)

---

## Overview

本方案覆盖「愈爪|宠物医院预约与在线问诊平台」单前端工程的两个入口（宠主端 `/` 与管理/医生工作台 `/admin`），目标是统一全站 **33 个数据页**（首页 `Home.vue` + 32 个原 `v-loading` 页面共 35 处加载态）的加载表现：消除遮罩覆盖页标题与返回键、首载期误显空态与「共 0 条」、9 张后台表格接口失败时静默显示空态、后台按钮加载态低对比度、以及异步路由分包下载期间无过渡反馈等问题，同时保持首屏零组件库隔离、遵守 ESLint 10 分层禁导与复杂度护栏，以及 PR 5C 上线的 TS 增量行覆盖率门禁与增量变异测试（当前 `advisory` 观察模式）。

架构上采用最小必要共享集：公共原语样式 `skeleton.css` + 3 个共享组件（`DoctorCardSkeleton.vue`、`ChatSkeleton.vue`、`RouteProgressBar.vue`）+ 3 个位于 `frontend/src/utils/` 的无计时器纯逻辑模块（`loadingPhase.ts`、`routeProgress.ts`、`consultPanelState.ts` 扩展），使核心加载不变量自动受 TS 增量行覆盖与变异测试保护；其余页面在页内用 `.sk` 原语加容器 `min-height` 占位；后台 10 张表格保持 `<el-table>` 挂载并在 `#empty` 插槽区分骨架行与空态文案，直接复用既有 `tableDensity.ts` 动态隐列；动效与延迟显现全部由 CSS 驱动，不引入 JS 计时器。非骨架稳态视觉缺陷移出本设计另建清单追踪；宠物过敏史医疗语义误报（P1-1）单独作为首个热修 PR 落地。

本方案拆为 **6 个互不重叠、零重复返工的小 PR** 顺序推进（每个页面文件仅在一个 PR 中修改）：

| 批次 | 目标 | 覆盖问题 | 文件规模（含新增/工具/单测） |
| :--- | :--- | :--- | :---: |
| **PR 1** | 独立医疗语义热修：过敏史精确判定与展示修复 | P1-1（`MyPets.vue` 原文中性展示 + `admin/Pets.vue` 避免 `'无'` 遮盖既往病史） | 5 代码/配置 + 2 截图（`07`/`29`） |
| **PR 2** | 后台按钮加载态低对比度修复 | P0-3b（`admin.css` 单文件去除 `.is-loading::before` 30% 白遮罩） | 1 文件 |
| **PR 3** | 问诊室加载态与状态机专项（双端一次到位） | P0-1（`ConsultConnState` + `resolveChatEmptyView` + `ChatSkeleton` + 双端 `ConsultRoom` / `ConsultPanel`） | 8 文件 |
| **PR 4** | 骨架原语 + 路由进度条 + 宠主端其余 14 页一次到位 + 工具适配 | P0-2、P1-0（路由过渡）、P0-5（`Home` 骨架对齐） | 14 页面 + 20 底座/工具/配置/单测 |
| **PR 5a** | 后台 10 张表格页（含 `Appointments` 双视图与 `ConsultRecords` 抽屉）：补 9 页失败态 + 空态/计数门控 + `#empty` 骨架 | P0-3a（表格部分，优先补齐 9 页接口失败误显空态的功能缺陷） | 10 页面文件 |
| **PR 5b** | 后台其余 7 个非表格页：`Dashboard` 二段占位与失败重试、`Workbench` 单栏骨架及卡片/详情页 | P0-3a（工作台、接诊台与非表格页） | 7 页面文件 |

---

## The Problem

### 1. 调研范围与测量口径说明

2026-11-29 使用 Ego Lite 对线上站点 `https://yuzhua-petclinic.top`（及 `/demo` 入口）开展了单人只读走查，覆盖宠主端 `430×932 @2x` / `1440×900`（游客与演示账号 `zhangsan`）、管理端 `1440×900`（`admin`）与医生端 `1440×900`（`doctor01`），记录了 27 张加载态与稳态截图及页面高度观察，并对照 `main` `71bf8a7` 源码定位根因。本次走查截图未入库归档，结论未经第二人复核；下文引用的线上高度数值受线上数据条数影响，仅作问题示例，不作为本地回归基线（可复现本地基线在 PR 4 开工前通过 `tools/skeleton_check.mjs` 采集归档）。

由于走查终端经本机代理访问位于海外的源站（`47.250.169.146`），且采集脚本在浏览器网络层注入了固定延迟，结论按三类口径区分：

*   **结构性结论（与代理和注入延迟无关）**：加载态实现不统一、遮罩覆盖页标题与返回键、加载期容器高度跳变、问诊室 `!historyReady` 误显空态、后台表格加载期透出「共 0 条」与 `empty-text`、9 张后台表格接口失败无降级、按钮 `.is-loading::before` 叠加 30% 白遮罩导致低对比度，均由前端 DOM 结构、CSS 规则与条件渲染逻辑决定。
*   **受 CDP 注入延迟影响的耗时记录（不作为线上性能基线）**：为稳定截获各页加载帧，采集脚本在浏览器网络层注入了 `2500 ms` 延迟，因此走查中记录的路由提交耗时（`2526–2622 ms`）与问诊室空态停留时长（`1–2 s`）仅反映注入延迟下的帧窗口，不代表国内直连海外源站的延迟分布。
*   **国内直连常态参考口径**：按 [frontend-cold-start-optimization.md](frontend-cold-start-optimization.md) 与 [AGENTS.md](../../AGENTS.md) 规矩四基线（`250–300 ms` RTT、`10/22/38.7 KB/s`），未缓存异步路由需串行下载路由 JS/CSS（首次进入非首屏页还包含 Element Plus 按需共享块）再等待业务 API 与 WebSocket 握手，耗时处于数百毫秒至数秒级（估算值，未实测）。

### 2. 全站加载机制分布现状（基准 `71bf8a7` 源码核查）

可复现盘点命令：`git grep -n "v-loading" -- 'frontend/src/**/*.vue'`（共 32 个文件、35 处）。

| 机制 | 数量 | 所在位置 | 现状问题 |
| :--- | :---: | :--- | :--- |
| 全局冷启动 HTML 壳 | 1 处 | `frontend/index.html`（`.boot-shell`） | 仅覆盖首次进入白屏，不涉及站内路由与数据加载 |
| 局部纯 CSS 静态骨架 | 1 页 | `frontend/src/views/client/Home.vue`（`.sk*`） | 仅首页私有样式，未抽公共原语；无呼吸动效；科室骨架高度与真实内容存在偏差（示例 `142 px` vs `153 px`） |
| Element Plus `v-loading` 遮罩 | 32 文件 / 35 处 | 宠主端 14 文件 15 处；管理/医生端 18 文件 20 处 | 挂载层级不统一、容器加载前后高度跳变明显、多处锁死标题/返回键/CTA、与表格空态及按钮加载态冲突 |
| 异步路由懒加载过渡 | 0 处 | `frontend/src/router/index.ts`（除首屏静态并入的 3 个路由页 + `ClientLayout` 外全部懒加载，名单见 `frontend/eslint.config.js` `ENTRY_*` 常量） | 首次点击未缓存异步路由下载分包期间旧页无进度反馈 |

### 3. 核心问题清单（本设计范围）

| 编号 | 源码锚点（基准 `71bf8a7`） | 现象与根因 | 归属 PR |
| :--- | :--- | :--- | :---: |
| **P1-1（医疗语义）** | `frontend/src/views/client/MyPets.vue` 的 `v-if="p.allergy"`；`frontend/src/views/admin/Pets.vue` 的 `{{ row.allergy \|\| row.medicalHistory \|\| '—' }}`（全仓 `git grep allergy` 仅此 2 处展示） | 宠主端对 `"无"` / `"暂无"` 渲染 `.warn` 橙色警示块，构成误报；后台宠物表因 `row.allergy` 短路，种子数据中 10/11 只 `allergy='无'` 的宠物里 6 只有真实 `medical_history`（如布丁「2024年曾患胃肠炎」），全部被 `'无'` 遮盖。同时不可把「暂无」/「无已知过敏」改写成「无」，避免把未知改为确定阴性。 | PR 1 |
| **P0-3b** | `frontend/src/styles/admin.css` 的 `.el-button--primary` 覆写规则 | Element Plus 处于 loading 时不附加 `is-disabled`，主按钮背景仍命中 `--color-action`（`#d92549`，配白字约 `4.9:1`），但 theme-chalk 的 `.el-button.is-loading::before` 在其上叠加 30% 白色遮罩（`--el-mask-color-extra-light`，`#ffffff4d`），形成浅粉底白字（低于 WCAG AA `4.5:1`）。全站后台当前无 `type="danger"` loading 按钮，直接覆盖 `body.admin-mode .el-button.is-loading::before` 可一并防未来回归。 | PR 2 |
| **P0-1** | `frontend/src/views/client/ConsultRoom.vue`、`frontend/src/views/admin/ConsultRoom.vue` 根容器 `v-loading`；`frontend/src/components/ConsultPanel.vue` 的 `<el-empty v-if="!rows.length">` 与 `<StatusChip>正在同步会话…</StatusChip>`；`frontend/src/utils/consultPanelState.ts` 的 `onState` / `stop` / `MODERATION` | 进入问诊室先被全屏 `v-loading` 覆盖锁死返回键；`consultDetail` 返回后挂载 `ConsultPanel`，在 `HISTORY` 帧到达前 `<el-empty>` 仅判断 `!rows.length`，误显「还没有消息」，违背 [design.md](../design.md#L74)「加载中、失败、空列表与对象不存在分别展示」。且 `consultPanelState.ts` 在重连（`onState`）与终态（`stop()`）均重置 `historyReady = false`，正常已结束会话初始即 `closed === true`，需独立区分审核停机与正常结束。 | PR 3 |
| **P0-2** | `frontend/src/views/client/` 下 13 页 14 处 `v-loading`（`ConsultRoom` 已归 PR 3，完整清单见 §6 PR 4 表） | 首页 `/` 使用卡片骨架，相邻 `/doctors` 呈现空白容器加旋转弧；详情与挂号页加载期容器高度大幅塌陷（示例：`/doctor/1` 约 `120 px → 1897 px`，`/order/10` 约 `60 px → 1142 px`）；多处根遮罩盖住静态页标题、返回键与「发起问诊」主按钮。另核实：`DoctorDetail.vue` 通过 `Promise.all` 一次拉回详情与全部号源，`pickDate()` 为本地筛选不发请求，仅评价区存在 `reviewsFailed` 局部重试。 | PR 4 |
| **P0-5** | `frontend/src/views/client/Home.vue` 私有 `.sk*` 样式 | 首页骨架为无动效静态色块，未复用到相邻 `/doctors` 页，科室骨架高度与真实卡片存在偏差（示例 `142 px` vs `153 px`）。 | PR 4 |
| **P1-0（过渡反馈）** | `frontend/src/router/index.ts` | 首次点击未缓存异步路由下载分包期间旧页无过渡反馈，底栏或侧栏高亮不切换，弱网下可能导致用户重复点击（未观测，推断）。进度条仅补齐状态反馈，不缩短下载耗时。 | PR 4 |
| **P0-3a** | `frontend/src/views/admin/` 下 17 页 19 处 `v-loading`（`ConsultRoom` 已归 PR 3；10 张 `<el-table>` 页含 `Appointments` 双视图与 `ConsultRecords` 抽屉，另加 `Dashboard`、`Workbench`、`Reviews`、`MySchedule`、`AppointmentDetail`、`RecordDetail`、`Profile`） | 后台表格首载时高度压扁、顶部摘要直出「共 0 条」、半透明遮罩下透出 `<el-table>` `empty-text`，且除 `Appointments.vue` 外其余 **9 张表格页当前缺少 `failed` 状态与 `LoadFailure`，请求失败时静默显示空态**；`Dashboard.vue` 主体在 `v-else-if="vo"` 内，首载主体区仅有单个 loading 图标，且 `vo` 返回后异步加载 4 个 ECharts chunk 期间 `.cv` 空白，`loadEcharts()` 异常目前在 `draw()` 中被静默吞掉；`Workbench.vue` 为单栏 `article.record-sheet` 病历表，首载无占位。 | PR 5a + PR 5b |

其余非骨架稳态视觉与交互观察项已移至文末 [`## Out of Scope Follow-ups`](#out-of-scope-follow-ups) 另建 Issue 追踪。

---

## Goals

1.  **修复医疗语义误报与按钮加载态低对比度（PR 1–PR 2）**：
    *   `MyPets.vue` 对非真实过敏值以中性样式原样展示原文，不触发 `.warn` 橙色警示；`admin/Pets.vue` 不让 `'无'` 遮盖真实 `medicalHistory`；混合过敏语句一律保留警示。
    *   `admin.css` 消除 `.el-button.is-loading::before` 30% 白遮罩，实心主按钮加载态维持 `--color-action`（`#d92549`）配白字（约 `4.9:1`，满足 WCAG AA `4.5:1`）。
2.  **建立全站 33 个数据页的加载态不变量并用纯逻辑单测兜底（PR 3–PR 5b）**：
    *   加载遮罩或骨架不覆盖静态页标题、返回入口与主 CTA；
    *   数据首次成功到达前不渲染空态文案与「共 0 条」，首载失败点击重试回到骨架态（不显示淡化失败面板）；9 张后台表格补齐接口失败降级至 `LoadFailure`；
    *   核心视图状态判定下沉至 `frontend/src/utils/`（`consultPanelState.ts`、`loadingPhase.ts`），由自动化单测与 `tools/skeleton_check.mjs` DOM 断言双重验证；
    *   宠主核心链路具备结构对齐的骨架占位，其余页面通过公共 `.sk` 原语与容器 `min-height` 约束首载高度。
3.  **守住首屏包体与工程门禁**：
    *   首屏新增组件与工具模块零 `element-plus` / `@element-plus/icons-vue` / `axios` / `echarts` 依赖，逐个纳入 `frontend/eslint.config.js` 的 `ENTRY_COMPONENTS` 与 `src/utils/` 独立规则块，并在 `frontend/tests/eslint-rules.test.mjs` 补齐正/负例；
    *   全量通过 `npm run verify`（含 `ENTRY_GZIP_MAX = 85 KB`、`HTML_GZIP_MAX = 14 KB`，每个涉及首屏的 PR 附改前/改后 `npm run bundle-budget` 输出人工核对净增量）、`tools/check-diff-coverage.mjs --lang ts --min 80`（强制门禁）与 `tools/run-incremental-mutation.mjs --lang ts --mode advisory`（增量变异测试，当前 `advisory` 观察模式）。
4.  **补齐异步路由分包过渡反馈（P1-0）**：
    *   在 `App.vue` 顶层新增 `2 px` 中性色（`--color-ink`）路由进度条，导航超过 `150 ms`（经验阈值，L3 复核）由激活态 CSS `transition-delay` 显现，退出立即淡出，正确处理重叠导航取消与重定向，并兼容 `prefers-reduced-motion: reduce`。

---

## Non-Goals

*   **宠主端不引入 `el-skeleton`，全站不引入 `nprogress` 等第三方进度条库**：宠主首页已使用原生 `.sk` 样式，非首屏宠主页引入 `el-skeleton` 会形成两套圆角、色阶与动效体系；路由进度条挂载于首屏 `App.vue`，须保持零外部依赖。后台页不在首屏隔离边界内，不强制零 `element-plus`，直接依托 `<el-table>` `#empty` 插槽。
*   **不改动后端接口、SQL 结构或 WebSocket 协议**。
*   **不做首跳分包预取、问诊 WebSocket 提前建连与底栏/侧栏乐观高亮**：这些属于缩短等待时长或改造导航状态机范畴，不在本加载态反馈方案内；如后续另立项，须先基于 Vite build manifest 量化关键首跳（`/doctors`、`/doctor/:id`、`/consult/:id`、`/admin/dashboard`）的 gzip 载荷，并遵守 [AGENTS.md](../../AGENTS.md) 规矩四两阶段带宽隔离顺序。
*   **不纳入非骨架稳态视觉缺陷修复与信息架构调整**（原 P1-2 头像淡入、P1-3 环形图、P1-4 后台配色与操作列、P2-1..4、`/me/*` 顶部堆叠、问诊角标口径、`MyProfile.vue` 刷新覆盖输入），统一转入文末 [`## Out of Scope Follow-ups`](#out-of-scope-follow-ups) 另建 Issue。
*   **不扩大 `test:coverage` 的 95% 全量覆盖率门禁对象**：仍仅卡 `tools/style-guard/index.mjs` 与 `src/utils/tableDensity.ts`；新增纯逻辑 TS 放 `frontend/src/utils/`，由 PR 5C 的增量覆盖率门禁与增量变异测试（`advisory` 模式）覆盖。
*   **不改变 PR 2–PR 5b 稳态页面的排版与配色**：PR 1（过敏史热修）因修复种子数据 `'无'` 的误报与遮盖，**显式更新 `07-client-pets.png` 与 `29-admin-pets.png` 基线**；其余 PR 2–PR 5b 合并前均运行全量 `node tools/screenshots.mjs`，要求 32 张图宽高偏差均为 `0` 且人工复核稳态画面无布局回退。
*   **不以「开代理访问线上域名」的耗时数据充当回归验收依据**。

---

## Resolved Decisions

以下 4 项边界已定案，正文直接按结论编写：

1.  **过敏史独立热修**：拆为 PR 1 单独合入，同步修复 `MyPets.vue`（原文中性展示）与 `admin/Pets.vue`（不遮盖 `medicalHistory`），并同步更新 `07-client-pets.png` 与 `29-admin-pets.png`；其余非骨架 P1/P2 视觉问题移出本设计。
2.  **后台表格刷新与查询按钮**：二次筛选/翻页保留当前表体，仅在表体容器叠加 `.pc-refreshing`（不加第二条顶部进度条）；PR 5a 移除表格 `v-loading` 后双 spinner 自然消失，因此**保留后台查询/刷新按钮的 `:loading="loading"`** 以维持即时点击反馈与防连点，仅在 PR 2 用 CSS 修补 `.is-loading::before` 对比度。
3.  **无计时器纯函数状态机**：取消 6-ref + 3 个 JS 计时器的重型 `useLoadingState`，改为在 `frontend/src/utils/loadingPhase.ts` 抽出纯函数 `resolveViewPhase` 与极简无计时器竞态 helper（强制内置 `requestId`），确保核心不变量进入 PR 5C 覆盖率/变异测试保护范围。
4.  **排班列表默认排序**：移出本设计，随非骨架清单单独评估。

---

## Critical User Journeys (CUJs)

### CUJ 1：弱网下宠主从首页找医生并进入确认挂号

*   **Given**：本地生产构建并仿真国内直连弱网（`250–300 ms` RTT、`38.7 KB/s`），首页已完成渲染。
*   **When**：用户依次点击「找医生」→ 某位医生卡片 →「立即挂号」（或在慢速导航 A 尚未完成时改点导航 B）。
*   **Then**：
    1.  站内路由切换超过 `150 ms` 未完成时，页面顶部出现 `2 px` 中性色（`--color-ink`）进度条；`150 ms` 内完成的切换不显现；导航 A 被 B 取消时进度条不被 A 的 `afterEach` 提前熄灭；最终导航完成或报错后进度条立即开始淡出（无 150 ms 退出延迟）。
    2.  进入 `/doctors` 后，页标题、搜索框与筛选栏立即可见；数据到达前列表区渲染与首页共用的 `DoctorCardSkeleton`（移动 3 卡、桌面 6 卡 2 列），不出现空白容器。
    3.  进入 `/doctor/:id` 与 `/book/:doctorId` 后，返回入口与页标题始终可见且可点击，正文区按资料卡/日期条/时段比例渲染骨架，固定底栏 `.pc-cta-bar` 首载期间隐藏、数据就绪后随正文呈现；接口失败时渲染 `LoadFailure`，点击重试回到骨架态（不淡化失败面板）。

### CUJ 2：宠主或医生进入问诊会话（含正常结束、断线重连与异常终态）

*   **Given**：存在进行中会话、正常已结束且含历史消息的会话，以及可能发生断线重连、同步失败或审核关闭的会话（仿真同步延迟 `500 ms–2 s`）。
*   **When**：用户点入 `/consult/:id`（或医生点入 `/admin/consult/:id`），并经历首载、重连或异常终止。
*   **Then**：
    1.  顶部返回按钮与标题栏立即可操作，不被全屏遮罩覆盖；`consultDetail` 尚未返回（`!session`）期间，页面层使用与 `ConsultPanel` 相同的 `.room` / `.box` / `.editor` 外框渲染 `ChatSkeleton`。
    2.  `session` 到达挂载 `ConsultPanel` 后，无论进行中还是正常已结束会话（`closed === true`），在 `HISTORY` 帧到达前（`rows.length === 0` 且未审核停机）消息区延续展示 `ChatSkeleton` 并复用顶部现有 `<StatusChip>正在同步会话…</StatusChip>`，不渲染「还没有消息」空态；输入框允许输入草稿，发送/图片/建议按钮保持禁用。
    3.  `HISTORY` 帧到达后替换为真实消息并滚动到底部；仅当 `historyReady && rows.length === 0 && !moderated` 时渲染空态引导。
    4.  已有消息后发生断线重连或进入 `failed` / `sync-failed` / `replaced` 终态，始终保留已渲染消息列表（顶部状态条独立提示）；0 条消息进入终态或被审核处置（`moderated === true`）时清除骨架且不误显空态。

### CUJ 3：管理员或医生进入工作台与后台表格，并执行筛选翻页

*   **Given**：以管理员或医生身份已登录后台。
*   **When**：用户进入 `/admin/dashboard`（并切换近 7/14/30 天统计周期），随后进入 `/admin/appointments`（及其他 9 张表格页）执行筛选与翻页。
*   **Then**：
    1.  首次进入 `/admin/dashboard` 呈现匹配角色的页内骨架（医生端含 `.doctor-summary` 行）；`vo` 到达后 4 块 `.cv` 图表容器保持挂载，容器内绝对定位覆盖层显示图表骨架直至 `loadEcharts()` + `draw()` 完成；若 ECharts 加载失败，显示局部失败提示与「重试加载图表」按钮（不静默留白）；切换 `days` 时保留当前视图并叠加 `.pc-refreshing`。
    2.  首次进入 10 张后台表格页时，筛选条与 `<el-table>` 真实表头（遵守 `tableDensity` 动态隐列）立即可见，总数位显示行内 `.sk` 占位（不显示「共 0 条」），`#empty` 插槽渲染 6–8 行 `.sk` 条带，不透出 `empty-text`。
    3.  二次筛选或翻页时保留既有表格内容，仅在表体容器叠加 `.pc-refreshing`（不覆盖筛选条与分页器）；查询按钮保留 `:loading="loading"` 作为即时点击反馈（无表格遮罩故不再出现双 spinner），实心主按钮加载态维持 `--color-action` 配白字（约 `4.9:1`）。10 张表首载接口失败时均渲染 `LoadFailure` 重试，不静默显示空态。

---

## Technical Design

### 1. 加载态分层治理规则矩阵

按「视图阶段（`ViewPhase`）× 页面原型」执行统一不变量：

| 页面原型 | 首载（`initial`） | 刷新（`refreshing`） | 空态 / 失败不变量 |
| :--- | :--- | :--- | :--- |
| **卡片流列表**（首页、找医生、我的预约、宠物档案、病历、公告、问诊列表、后台评价、医生排班、医生预约清单） | 标题、返回、主 CTA 与筛选区常驻；列表容器挂 `:aria-busy="loading"` 并输出骨架（`Home`/`DoctorList` 用 `DoctorCardSkeleton`，其余页内 `.sk` 原语 + `min-height`） | 保留已有列表，仅列表容器叠加 `.pc-refreshing`（`transition-delay: 120ms`）；刷新失败保留已有列表并提示错误，不切整页 `LoadFailure` | `phase === 'empty'` 渲染空态；`phase === 'failed'`（首载失败）渲染 `LoadFailure`，重试回到 `initial` |
| **详情 / 表单 / 聊天 / 工作台**（医生详情、确认挂号、预约详情、病历详情、公告详情、发起问诊、评价表单、双端问诊室、工作台、接诊台、后台详情） | 返回按钮与静态页标题常驻；正文容器挂 `:aria-busy="loading"` 并用页内 `.sk` 原语（问诊室用统一外壳 `ChatSkeleton`）占位；`Booking`/`OrderDetail` 的 `.pc-cta-bar` 首载隐藏 | 仅受影响子区进入刷新态（`Dashboard` 切 `days`、`ConsultRoom` `@status-changed="load"` 保留当前 `session` 刷新）；`DoctorDetail` 切日期为本地筛选，不发请求 | 保持既有局部降级（`Booking` 宠物档案重试、`DoctorDetail` `reviewsFailed` 评价重试）；`Dashboard` 新增 `chartFailed` 图表重试；整页首载失败渲染 `LoadFailure` |
| **后台数据表格**（10 张 `<el-table>` 页） | 筛选条与 `<el-table>` 常驻（真实表头复用 `tableDensity` 隐列）；摘要计数用行内 `.sk` 占位替代「共 0 条」；`#empty` 插槽渲染 6–8 行 `.sk` 条带，不显示 `empty-text` | 保留旧表体，仅表体容器叠加 `.pc-refreshing`；查询/刷新按钮保留 `:loading="loading"`，无表格遮罩故仅单 spinner | 10 张表全部接入 `loadingPhase.ts`，首载失败渲染 `LoadFailure`；仅 `phase === 'empty'` 显示 `empty-text` |
| **异步路由分包**（`frontend/src/router/index.ts`） | 站内导航（`from !== START_LOCATION`）触发 `startRouteProgress()`，超过 `150 ms` 经激活态 CSS `transition-delay` 显现顶部 `2 px` 进度条 | 分包已缓存时导航通常在 `150 ms` 内完成，进度条不显现 | `afterEach` 忽略 `NavigationFailureType.cancelled`，其余情况与 `onError` 复位进度条；chunk 404 自愈继续交由 `main.ts` `vite:preloadError` |

### 2. 纯逻辑状态模块（均位于 `frontend/src/utils/`，受 PR 5C 门禁覆盖）

#### 2.1 通用视图阶段与无计时器竞态 Helper（`frontend/src/utils/loadingPhase.ts`）

抽离单一枚举与零 JS 计时器的请求竞态封装，避免 32 份 `.vue` 模板散落三布尔组合且绕过 PR 5C 覆盖率/变异测试：

```ts
export type ViewPhase = 'initial' | 'refreshing' | 'ready' | 'empty' | 'failed'

export interface ViewPhaseInput {
  loading: boolean
  loadedOnce: boolean
  failed: boolean
  hasData: boolean
}

export function resolveViewPhase(input: ViewPhaseInput): ViewPhase
```

真值规则（单一真源）：
1.  `input.loading && !input.loadedOnce` → `'initial'`；
2.  `input.loading && input.loadedOnce` → `'refreshing'`；
3.  `input.failed && !input.loadedOnce` → `'failed'`（首载失败；点击重试时 `loading` 置 `true` 且 `loadedOnce` 仍为 `false`，直接回到 `'initial'` 骨架态，不会出现淡化失败面板）；
4.  `input.hasData` → `'ready'`（刷新失败时 `loadedOnce === true` 且保留旧数据，继续保持 `'ready'` 并通过 `ElMessage.error` / `toast` 提示错误，不清空已展示内容）；
5.  其余 → `'empty'`。

同步导出极简无计时器 `createViewLoader()`（或 `useViewLoader()`）：内置单调递增 `requestId` 丢弃过期响应，提供 `{ loading, loadedOnce, failed, run<T>(task: () => Promise<T>), reset() }`；**仅当 `task` 成功完成且未过期时才将 `loadedOnce` 置为 `true`**；不含任何 `setTimeout`。

**同路由跨 ID 复用处理（`/doctor/1 → /doctor/2` 等详情页）**：核实全站 4 处 `<router-view />`（`App.vue`、`ClientLayout.vue`、`AdminLayout.vue`、`Mine.vue`）均未加 `:key`，且除 `Workbench.vue` 外绝大多数详情页在 `setup` 期一次性读取 `const id = Number(route.params.id)`。PR 4 在 `ClientLayout.vue` 与 `AdminLayout.vue` 的 `<router-view>` 上仅对带动态参数的详情路由绑定路径 key（如 `const viewKey = computed(() => Object.keys(route.params).length ? route.path : undefined)`），这样：
*   切换 `/doctor/1 → /doctor/2`、`/order/10 → /order/11` 时组件干净重建，`loadedOnce` 与旧实体数据自动清空，不会在 `.pc-refreshing` 下短暂露出上一位医生或上一份病历；
*   `/doctors?keyword=a → /doctors?keyword=b` 等 query 变更与 `/me/*` 静态子路由切 Tab 均返回 `undefined`，不触发额外组件重挂。

#### 2.2 问诊室状态联合类型与空区判定（`frontend/src/utils/consultSocket.ts` + `consultPanelState.ts`）

在 `consultSocket.ts` 与 `consultPanelState.ts` 中收敛连接状态为显式联合类型，消除 `state: string`：

```ts
export type ConsultConnState =
  | 'connect'
  | 'open'
  | 'close'
  | 'error'
  | 'replaced'
  | 'failed'
  | 'sync-failed'

export type ChatEmptyView = 'skeleton' | 'empty' | 'none'

export function resolveChatEmptyView(
  state: ConsultConnState,
  historyReady: boolean,
  rowCount: number,
  moderated: boolean
): ChatEmptyView
```

设计原则与全函数规则：
*   **消息列表与空区解耦**：`ConsultPanel.vue` 只要 `rows.length > 0` 就始终渲染消息列表（包括断线重连与 `replaced`/`failed`/`sync-failed` 终态，用户不丢失已拉取消息，顶部 `<StatusChip>` 独立报告连接/终态）；
*   **独立追踪 `moderated: StateBox<boolean>`**：仅在收到 `MODERATION` 帧且 `buildModerationPatch(f.moderateStatus).shouldStop` 为 `true` 时置 `true`，不再拿 `roomClosed`（正常已结束会话 `session.status === 2` 初始即为 `true`）当作审核终止依据；
*   `resolveChatEmptyView` 按顺序覆盖全部 7 种 `ConsultConnState`：
    1.  `rowCount > 0` → `'none'`；
    2.  `moderated || state === 'failed' || state === 'sync-failed' || state === 'replaced'` → `'none'`（终态或审核处置：既不显示骨架也不显示「还没有消息」）；
    3.  `historyReady` → `'empty'`（含正常结束但无消息的会话）；
    4.  其余（`'connect' | 'open' | 'close' | 'error'` 且 `!historyReady`）→ `'skeleton'`。
*   **输入区行为**：`!historyReady`（含 `skeleton` 态）沿用 `ConsultPanel.vue` 现有行为——允许在输入框预打草稿，图片/建议到院/发送按钮保持 `:disabled="!historyReady"`，Enter 发送由 `canSendConsultMessage` 拦截。
*   **双层骨架无缝衔接**：双端 `ConsultRoom.vue` 移出顶部返回栏至加载区外；`!session && loading && !failed` 期间，页面层使用与 `ConsultPanel.vue` 同构的外壳（`.room` + `.box` 内放 `ChatSkeleton` + `.editor` 占位条），确保从 `!session` 切换挂载 `ConsultPanel(skeleton)` 时边框、底色与底部高度无跳动；`@status-changed="load"` 保留当前 `session` 刷新，不卸载 `ConsultPanel`。

#### 2.3 P1-1 过敏史防漏报判定（`frontend/src/utils/allergy.ts`）

```ts
export function hasRealAllergy(raw: string | null | undefined): boolean
```

*   先执行 `raw.normalize('NFKC').trim()`，再剥离首尾中英文常见标点（`[。.,，、!！;；\s]`）；
*   为空串，或**整串精确匹配** `无` / `暂无` / `无过敏` / `无已知过敏` 时返回 `false`；
*   其余一切非空内容（含 `"无，但对青霉素过敏"`、`"无已知药物过敏，对鸡肉过敏"`）一律返回 `true`。
*   **展示点全量修复（2 处）**：
    1.  `frontend/src/views/client/MyPets.vue`：`hasRealAllergy(p.allergy)` 为 `true` 时保留 `.warn` 橙色警示块；`p.allergy` 非空但判定为 `false` 时，改为中性样式行**原样展示 `p.allergy` 原文**（不把「暂无」或「无已知过敏」改写成「无」）。
    2.  `frontend/src/views/admin/Pets.vue`：原 `{{ row.allergy || row.medicalHistory || '—' }}` 改为优先展示真实过敏史或合并展示，确保 `hasRealAllergy(row.allergy) === false` 时直接展示 `row.medicalHistory`（无病史时再回退 `row.allergy || '—'`），解决种子数据中 6 只宠物真实既往病史被 `'无'` 遮盖的问题。

### 3. 顶部路由进度条（`RouteProgressBar.vue` + `src/utils/routeProgress.ts`）

*   **状态模块（`frontend/src/utils/routeProgress.ts`）**：
    *   导出 `routeProgressActive: Ref<boolean>`、`startRouteProgress(): void`（幂等）、`finishRouteProgress(): void` 与导航处理辅助函数 `handleRouteAfterEach(failure: unknown): void`（内部用 `isNavigationFailure(failure, NavigationFailureType.cancelled)` 判断；被取消导航返回不复位，避免导航 A 被 B 取消时提前灭掉 B 的进度条）。
    *   **不采用裸计数器**：核实 `vue-router` 4 在守卫重定向（`NAVIGATION_GUARD_REDIRECT`）时直接递归 `pushWithRedirect`、不对原导航触发 `afterEach`，裸计数器会在鉴权重定向时永久泄露 `+1`。采用「忽略 `cancelled` 的 `afterEach` + `onError` 复位」可同时兼容重叠导航取消与鉴权重定向。
*   **路由接入（`frontend/src/router/index.ts`）**：
    *   在现有鉴权 `beforeEach` 之后新增独立守卫：`router.beforeEach((_to, from) => { if (from !== START_LOCATION) startRouteProgress() })`（首次冷启动深链由 `index.html` `.boot-shell` 承接，不叠进度条）；
    *   `router.afterEach((_to, _from, failure) => handleRouteAfterEach(failure))`；
    *   `router.onError(() => finishRouteProgress())`；chunk 404 自愈继续交由 `frontend/src/main.ts` 现有 `vite:preloadError` 30 秒防循环单次刷新处理。
*   **展示组件（`frontend/src/components/RouteProgressBar.vue`）**：
    *   挂载于 `frontend/src/App.vue` 顶层；`position: fixed; top: 0; left: 0; right: 0; height: 2px; pointer-events: none; z-index: 1500`（高于页面顶栏 `40`，低于 Element Plus 弹层基线 `2000`）；颜色使用 `var(--color-ink)`；
    *   **延迟仅写在激活态**：基础态 `.route-progress { opacity: 0; transition: opacity .15s var(--ease) 0ms; }`（退出时立即开始 150 ms 淡出，不额外等待），激活态 `.route-progress.is-active { opacity: 1; transition: opacity .15s var(--ease) 150ms; }`（快网 `< 150 ms` 完成不显现）；
    *   **动画形态**：激活态内部进度条做纯 CSS 不确定循环滑动/伸缩动画（不模拟走满 100%），结束直接淡出；`@media (prefers-reduced-motion: reduce)` 下显式声明 `transition: none; animation: none;`（激活即静态显示）。

### 4. 零依赖骨架原语与最小共享组件集

#### 4.1 公共样式（`frontend/src/styles/skeleton.css` 与 `admin.css`）

*   `frontend/src/styles/skeleton.css` 由 `frontend/src/main.ts` 与既有 `entry-el.css`、`main.css`、`admin.css` 并列导入。
*   **体积边界**：`skeleton.css` 仅放 `.sk` / `.sk-*` 原子类（底色 `var(--color-surface-strong)`、圆角 `var(--radius-xs)` / `var(--radius-full)`、`.sk-line` 对齐 `Home.vue` 既有 `15px`、`.sk-btn` `44px`）、`.pc-refreshing` 及首屏骨架所需样式；非首屏页面专属样式留组件 `<style scoped>`。
*   **卡片与刷新态挂载规则**：
    *   骨架卡片采用 `class="pc-card sk-card"` 组合复用既有卡片描边，避免双层描边；
    *   `.pc-refreshing` 定义 `opacity: .55; pointer-events: none; transition: opacity .15s var(--ease) 120ms;`，**只挂在列表或表体容器上，严禁包住筛选条、Tab 栏与分页器**。
*   **防闪烁与减少动效**：
    *   骨架首帧为静态色块，呼吸动画 `@keyframes sk-pulse` 仅改变 `opacity`，通过 `animation-delay: 300ms` 延后启动；
    *   显式声明 `@media (prefers-reduced-motion: reduce) { .sk { animation: none; } }`（抵消 `main.css` / `admin.css` 全局 `animation-duration: .01ms !important` 对无限动画造成的抖动）。
*   **后台按钮 `.is-loading` 对比度修补（`frontend/src/styles/admin.css`，PR 2）**：
    *   新增 `body.admin-mode .el-button.is-loading::before { background-color: transparent; }`，消除 30% 白遮罩，实心主按钮保持 `--color-action` 配白字（约 `4.9:1`），并一并覆盖未来可能新增的 `type="danger"` 加载按钮；
    *   **保留**后台 9 个列表页查询/刷新按钮的 `:loading="loading"`：PR 5a/PR 5b 移除列表/表格 `v-loading` 后已无双 spinner，按钮 `:loading` 维持即时点击反馈与内置 `pointer-events: none` 防连点。

#### 4.2 最小共享组件（仅 3 个，全部 `<script setup lang="ts">`、零 `element-plus` 导入）

1.  **`frontend/src/components/ChatSkeleton.vue`（PR 3）**：供双端 `ConsultRoom.vue` 与 `ConsultPanel.vue` 共用（4 条左右交错聊天气泡）；`admin/ConsultRecords.vue` 的 `el-drawer` 消息区为单列消息流，在页内用单列 `.sk` 条带，不套 `ChatSkeleton`。
2.  **`frontend/src/components/DoctorCardSkeleton.vue`（PR 4）**：供 `Home.vue` 与 `DoctorList.vue` 共用；结构对齐 `DoctorCard.vue`（`52×52` 圆形头像、2 行信息、右上费用块、2–3 枚擅长胶囊、评价行与 `44px` 按钮）；纯 CSS 媒体查询控制移动 3 卡 / 桌面 6 卡 2 列；清理 `Home.vue` 重复 `.sk-doc*` 样式并校准科室骨架高度消除 `142 px` vs `153 px` 偏差。
3.  **`frontend/src/components/RouteProgressBar.vue`（PR 4）**：见 §3。

其余宠主次级页、详情页与后台工作台/卡片页直接在各自模板内用 `.sk` 原语 + `min-height` 编写骨架；后台 10 张表格保持 `<el-table>` 挂载，在 `#empty` 插槽按 `phase === 'initial'` 渲染固定 6–8 行 `.sk` 条带，并配合 `.admin-list-summary` 行内 `.sk` 计数占位隐藏首载「共 0 条」。

#### 4.3 无障碍与工具就绪信号约定

*   `:aria-busy="loading"` 绑定在**稳定存在的数据区容器**上（不绑定在加载结束后会被移除的骨架根节点），骨架内部占位节点标注 `aria-hidden="true"`。

### 5. 工程护栏、包体基线与截图/录屏防脆弱

1.  **`frontend/eslint.config.js` 精确改动（PR 4）**：
    *   `ENTRY_COMPONENTS` 追加 `'src/components/RouteProgressBar.vue'`、`'src/components/DoctorCardSkeleton.vue'`，连同下方 2 个首屏 `src/utils/` 模块，首屏零组件库受限文件集由 16 个扩至 20 个（同步更新 [AGENTS.md](../../AGENTS.md) 规矩四）；
    *   不新建 `src/composables/` 目录：`src/utils/routeProgress.ts` 与 `src/utils/loadingPhase.ts`（均被首屏文件引入）仿 `src/utils/toast.ts` 新增独立规则块，应用 `restrictImports(ENTRY_CRITICAL_PATHS, [...ENTRY_CRITICAL_PATTERNS, ...UTILS_PATTERNS])`，并在 `src/utils/**/*.{js,ts}` 的 `ignores` 中排除这两个文件；
    *   全部新增纯逻辑 TS 文件位于 `frontend/src/utils/`，自动纳入 `tools/check-diff-coverage.mjs`（`>= 80%`）与 `frontend/stryker.config.mjs` 范围；
    *   同步在 `frontend/tests/eslint-rules.test.mjs` 补正/负例，验证上述 4 个首屏新增文件导入 `element-plus` 或 `@/views/**` 时被拦下。
2.  **`style-guard` 约定**：
    *   骨架类限定 `.sk` 与 `.sk-*`（刷新态 `.pc-refreshing` 列为例外）；颜色与圆角统一引用 `:root` token；不重声明 `.pc-title` 字号，不在 `views/admin/` 重写 `.page` / `.filter` / `.pager` 布局属性，不在容器类写死 `720px` / `760px` 字面量宽度。
3.  **包体实测基线与核对**：
    *   当前 `71bf8a7` 归档实测入口关键路径为 **`75.91 KB` gzip**（`index.js` `66.93 KB` + `index.css` `8.98 KB`，上限 `85.00 KB`，余量 `9.09 KB`；`/index.html` `1.65 KB` / 上限 `14.00 KB`），原始证据见 [`docs/test-evidence/20261127-guardrails-final/npm-verify.log`](../test-evidence/20261127-guardrails-final/npm-verify.log) 与 [`SUMMARY.md`](../test-evidence/20261127-guardrails-final/SUMMARY.md)。PR 4 说明中附改前/改后完整 `bundle-budget` 输出人工核对增量。
4.  **截图与录屏工具全量审计与防空转改造（PR 4 同步落地）**：
    *   **防空转两步等待规则**：由于异步分包未挂载前 `[aria-busy="true"]` 数量天然为 `0`，**必须先 `waitFor` 真实数据节点出现（确保分包与数据均已挂载），再等待 `document.querySelectorAll('[aria-busy="true"]').length === 0`**。
    *   **选择器不变量**：骨架 DOM 禁止复用 `tools/screenshots.manifest.json` 任何 `waitFor` / `tableSelector` 选择器（`.el-table__row`、`article.order`、`a.row`、`.appt-row`、`.slot-row`、`article.rev`、`.result article.doctor`、`div.cv canvas` 等）。
    *   **32 条 `tools/screenshots.manifest.json` 全量审计结论**：25 条已为静态登录页或真实数据节点，以下 **7 条**存在静态标题/输入框提前命中风险，在 PR 3 / PR 4 同步升级为真实数据选择器：
        *   `03-client-home.png`：原 `h1:has-text("为爱宠，找到合适的医生")` → 改为推荐医生真实卡片（如 `.doc-list article.doctor`）；
        *   `07-client-pets.png`：原 `h1:has-text("宠物档案")` → 改为 `article.pet`；
        *   `11-client-records.png`：原 `h1:has-text("病历处方")` → 改为真实病历条目选择器（`a.row` 或对应卡片类）；
        *   `14-client-review.png`：原 action `h1:has-text("评价本次就诊")` → 改为真实订单摘要节点；
        *   `10-client-consultroom.png`（原 `[aria-label="问诊消息"]`）、`32-doctor-consultroom.png` 与 `36-doctor-summary.png`（原 `[aria-label="问诊回复"]`）→ 改为等待真实消息节点 `.box .msg`（PR 3 同步修改）。
    *   **`tools/screenshots.mjs`**：在 `waitFor` 与 `actions` 之后、`assertText` 之前统一等待 `[aria-busy="true"]` 数量归零。
    *   **`tools/demo-video/record.mjs`**：L895（S01 首页）将原静态 `h1` + 不存在的 `.el-loading-mask` 等待改为先等真实医生卡片再等 `[aria-busy="true"]` 归零；L1366（S07 看板）保留前置 `div.cv canvas >= 4` 等待，将 `.el-loading-mask` 替换为 `[aria-busy="true"]` 归零。

### 6. 全站 33 个数据页分批实施清单（6 个零返工小 PR）

#### PR 1 — 独立医疗语义热修（过敏史精确判定与展示）

*   **核心改动**：新增 `utils/allergy.ts`（`hasRealAllergy`，`NFKC` + 标点含 `、` 剥离 + 精确匹配）与 `tests/allergy.test.mjs`；`MyPets.vue` 对非真实过敏值中性原样展示原文；`admin/Pets.vue` 修正 `allergy` 短路遮盖 `medicalHistory`；重拍更新 `07-client-pets.png` 与 `29-admin-pets.png`。
*   **文件清单**：
    *   `[Create]` `frontend/src/utils/allergy.ts`、`frontend/tests/allergy.test.mjs`
    *   `[Modify]` `frontend/src/views/client/MyPets.vue`、`frontend/src/views/admin/Pets.vue`、`frontend/stryker.config.mjs`、`docs/screenshots/07-client-pets.png`、`docs/screenshots/29-admin-pets.png`

#### PR 2 — 后台按钮加载态对比度修补

*   **核心改动**：`frontend/src/styles/admin.css` 新增 `body.admin-mode .el-button.is-loading::before { background-color: transparent; }`，消除 30% 白遮罩。
*   **文件清单**：
    *   `[Modify]` `frontend/src/styles/admin.css`

#### PR 3 — 问诊室加载态与状态机专项（双端 2 页一次到位）

*   **核心改动**：`consultSocket.ts` 与 `consultPanelState.ts` 收敛 `ConsultConnState` 7 值联合类型、新增独立 `moderated` 标志与全函数 `resolveChatEmptyView`；新增 `ChatSkeleton.vue`；`ConsultPanel.vue` 只要 `rows.length > 0` 恒渲染消息列表，空区按 `resolveChatEmptyView` 分支；双端 `ConsultRoom.vue` 移出返回栏并在 `!session && loading && !failed` 时以同构 `.room`/`.box`/`.editor` 外壳渲染 `ChatSkeleton`；同步升级 manifest `10`/`32`/`36` 等待 `.box .msg`；补充全边界单测。
*   **文件清单**：
    *   `[Create]` `frontend/src/components/ChatSkeleton.vue`
    *   `[Modify]` `frontend/src/utils/consultSocket.ts`、`frontend/src/utils/consultPanelState.ts`、`frontend/src/components/ConsultPanel.vue`、`frontend/src/views/client/ConsultRoom.vue`、`frontend/src/views/admin/ConsultRoom.vue`、`frontend/tests/consult-governance.test.mjs`、`tools/screenshots.manifest.json`

#### PR 4 — 骨架原语 + 路由进度条 + 宠主端其余 14 页一次到位 + 工具适配

| 文件（`frontend/src/`） | 现状 | 目标改造 |
| :--- | :--- | :--- |
| `main.ts` + `App.vue` + `router/index.ts` + `layouts/ClientLayout.vue` + `layouts/AdminLayout.vue` | 无路由过渡；无公共骨架样式；布局 `<router-view>` 无参数 key | `main.ts` 导入 `skeleton.css`；`router/index.ts` 接入 `utils/routeProgress.ts`（忽略 `cancelled`、`from !== START_LOCATION`）；`App.vue` 挂 `RouteProgressBar.vue`；布局 `<router-view>` 对带动态参数路由绑定 `route.path` key |
| `views/client/Home.vue` | 私有静态 `.sk*` | 接入 `skeleton.css` + `DoctorCardSkeleton.vue`，清理私有 `.sk-doc*` 样式，校准科室骨架高度与真实卡片对齐 |
| `views/client/DoctorList.vue` | `v-loading` 空白容器 | 标题/搜索/筛选常驻；接入 `loadingPhase.ts`；首载用 `DoctorCardSkeleton.vue`（移动 3 卡、桌面 6 卡 2 列），二次筛选用 `.pc-refreshing` |
| `views/client/DoctorDetail.vue` | 整页 + `loadingSlots` 2 处 `v-loading` | 移除 2 处 `v-loading`（号源随首载一次拉取，切日期本地筛选不发请求，不改变 `loadReviews` 串行行为）；首载页内 `.sk` 资料卡 + 日期条 + 时段占位 |
| `views/client/Booking.vue` | 整页 `v-loading` | 返回与页标题常驻；正文页内 `.sk` 医生行 + 时段卡 + 宠物行占位；固定底栏 `.pc-cta-bar` 首载期间隐藏 |
| `views/client/ConsultList.vue`、`NoticeList.vue`、`MyOrders.vue`、`MyPets.vue`、`MyRecords.vue` | 5 页列表 `v-loading` | 标题、Tab、筛选与主 CTA 常驻；接入 `loadingPhase.ts`；首载页内 3–4 张 `.pc-card.sk-card` 占位；切 Tab/筛选用 `.pc-refreshing` |
| `views/client/OrderDetail.vue` | 整页 `v-loading` | 返回与页标题常驻；行程头 + 4 节点进度轴 + 信息分节页内 `.sk` 占位；`.pc-cta-bar` 首载期间隐藏 |
| `views/client/NoticeDetail.vue`、`RecordDetail.vue`、`NewConsult.vue`、`ReviewForm.vue` | 4 页整页 `v-loading` | 返回与页标题常驻；正文页内按区块渲染 `.sk` 行与卡片占位 |

*   **文件清单**：
    *   `[Create]` `frontend/src/styles/skeleton.css`、`frontend/src/utils/loadingPhase.ts`、`frontend/src/utils/routeProgress.ts`、`frontend/src/components/RouteProgressBar.vue`、`frontend/src/components/DoctorCardSkeleton.vue`、`frontend/tests/loading-phase.test.mjs`、`frontend/tests/route-progress.test.mjs`、`tools/skeleton_check.mjs`
    *   `[Modify]` `frontend/src/main.ts`、`frontend/src/App.vue`、`frontend/src/router/index.ts`、`frontend/src/layouts/ClientLayout.vue`、`frontend/src/layouts/AdminLayout.vue`、`frontend/src/views/client/{Home,DoctorList,DoctorDetail,Booking,ConsultList,OrderDetail,NoticeList,MyOrders,MyPets,MyRecords,NoticeDetail,RecordDetail,NewConsult,ReviewForm}.vue`、`frontend/eslint.config.js`、`frontend/tests/eslint-rules.test.mjs`、`frontend/stryker.config.mjs`、`tools/screenshots.mjs`、`tools/screenshots.manifest.json`（更新 `03`/`07`/`11`/`14`）、`tools/demo-video/record.mjs`、`AGENTS.md`（规矩四首屏受限文件数同步）

#### PR 5a — 后台 10 张表格页（失败态补齐 + 门控 + `#empty` 骨架一次到位）

*   **涉及页面（10 文件 / 12 处 `v-loading`）**：`Appointments.vue`（管理表格视图 + 医生卡片流视图 2 处）、`Doctors.vue`、`Schedules.vue`、`Records.vue`、`Departments.vue`、`Users.vue`、`Pets.vue`、`Notices.vue`、`ConsultList.vue`、`ConsultRecords.vue`（表格 + `el-drawer` `msgLoading` 2 处）。
*   **目标改造**：
    *   全部接入 `loadingPhase.ts`，**除 `Appointments` 外其余 9 张表格页补齐 `failed` 状态与 `LoadFailure` 重试**（消除失败静默显示空态缺陷）；
    *   保持 `<el-table>` 挂载（复用真实表头与 `tableDensity` 隐列），`#empty` 插槽在 `phase === 'initial'` 渲染 6–8 行 `.sk` 条带，`phase === 'empty'` 渲染 `empty-text`；
    *   `.admin-list-summary` 首载显示行内 `.sk` 占位（不显示「共 0 条」）；刷新态仅在表体容器叠加 `.pc-refreshing`，保留查询/刷新按钮 `:loading="loading"`；
    *   `Appointments.vue` 医生卡片流同步接入页内 `.sk` 卡片与 `.pc-refreshing`；`ConsultRecords.vue` 抽屉消息区用单列 `.sk` 条带占位（不用左右交错 `ChatSkeleton`）。
*   **文件清单**：
    *   `[Modify]` `frontend/src/views/admin/{Appointments,Doctors,Schedules,Records,Departments,Users,Pets,Notices,ConsultList,ConsultRecords}.vue`

#### PR 5b — 后台其余 7 个非表格页（工作台、接诊台与卡片/详情页）

*   **涉及页面（7 文件 / 7 处 `v-loading`）**：`Dashboard.vue`、`Workbench.vue`、`Reviews.vue`、`MySchedule.vue`、`AppointmentDetail.vue`、`RecordDetail.vue`、`Profile.vue`。
*   **目标改造**：
    *   **`Dashboard.vue`**：首载渲染匹配角色的页内 `.sk` 骨架（医生端含 `.doctor-summary` 行）；`vo` 返回后 4 块 `.cv` 画布容器保持挂载与 `260px` 尺寸，以容器内绝对定位覆盖层显示图表骨架直至 `loadEcharts()` + `draw()` 完成；新增 `chartFailed` 状态，在 `loadEcharts()` 异常时于图表区渲染失败提示与「重试加载图表」按钮（不再静默吞错）；切换 `days` 走 `.pc-refreshing`；保持 `elTrend`/`elStatus`/`elDept`/`elTop` ref 时序与 `21-admin-dashboard.png` 兼容；
    *   **`Workbench.vue`**：按单栏 `article.record-sheet`（病历头 + `100px 1fr` 若干 `.record-section`）渲染页内骨架，保留现有 `loadRequest`；
    *   **`Reviews.vue`、`MySchedule.vue`**：筛选条常驻、计数位首载行内 `.sk` 占位、列表区 4–6 条页内 `.sk` 卡片、刷新叠加 `.pc-refreshing`；
    *   **`AppointmentDetail.vue`、`RecordDetail.vue`、`Profile.vue`**：头部与返回入口常驻，正文区页内 `.sk` 分节占位。
*   **文件清单**：
    *   `[Modify]` `frontend/src/views/admin/{Dashboard,Workbench,Reviews,MySchedule,AppointmentDetail,RecordDetail,Profile}.vue`

> 页面闭合核对：宠主端 15 页（PR 3 `1` + PR 4 `14`）+ 后台端 18 页（PR 3 `1` + PR 5a `10` + PR 5b `7`）= **全站 33 个数据页（32 个 `v-loading` 文件 35 处 + `Home.vue`）**，无任何页面跨 PR 重复修改。

---

## Alternatives Considered

### 1. 仅做遮罩下移与空态门控，不引入任何骨架组件与路由进度条

*   **Pros**：改动量最小，零新增组件与首屏 CSS。
*   **Cons**：宠主首页已有卡片骨架，相邻 `/doctors`、`/doctor/:id`、`/book/:id` 与 `/consult/:id` 仍以空白容器加旋转弧呈现，跨页加载形态割裂；异步路由首次下载仍无进度反馈。
*   **Reason for Rejection**：将最小必要骨架直接并入各端单次 PR 一次落完，避免先改一遍遮罩再返工加骨架。

### 2. 非首屏页面采用 Element Plus `el-skeleton`

*   **Pros**：非首屏路由为异步 chunk，不影响首屏零组件库隔离边界。
*   **Cons**：宠主首页已使用原生 `.sk` 骨架，非首屏宠主页改用 `el-skeleton` 会在同一入口形成两套圆角、色阶与扫光动效；后台表格套用 `el-skeleton` 仍需处理与表头对齐问题。
*   **Reason for Rejection**：宠主端保持统一原生 `.sk` 原语；后台表格不强制零 `element-plus`，改为保持 `<el-table>` 挂载并在 `#empty` 插槽渲染 `.sk` 行，维护成本更低。

### 3. 后台首载卸载 `<el-table>` 并用独立 `TableSkeleton` 自绘表头

*   **Pros**：首载期完全不触发 `<el-table>` 空态渲染。
*   **Cons**：`admin/Doctors.vue` 等页面通过 `tableDensity.ts` 的 `hiddenColumns()` 按容器宽度分 6 档动态隐列，独立 `TableSkeleton` 的静态列权重会在各断点与真实表头错位，且 10 张表需重复维护列配置。
*   **Reason for Rejection**：保持 `<el-table>` 挂载并利用 `#empty` 插槽渲染骨架行，直接复用真实表头与动态隐列。

---

## Risks & Mitigations

*   **`ConsultPanel.vue` 为双端共享组件，改动同时影响宠主与医生问诊**：抽离为独立 PR 3，核心逻辑收口在 `resolveChatEmptyView` 全函数并配 7 状态 + 正常结束/审核停机全边界单测。
*   **路由进度条在 `10–38.7 KB/s` 弱网下的体验上限**：首次进入非首屏页仍需下载 Element Plus 按需共享块，2 px 进度条只提供状态反馈、不缩短等待时长；待本方案落地后，如实测首跳耗时超预期，再基于 Vite build manifest 量化载荷另立预取优化项。
*   **宠主次级页与后台采用近似骨架加 `min-height`，仍可能存在残留高度变化**：宠主核心链路按真实组件尺寸对齐，后台表格复用真实表头与行高；通过 `tools/skeleton_check.mjs` 记录改前/改后 CLS 与容器高度差对照。
*   **标题外移或移除 `v-loading` 后截图与录屏工具抢跑或空转**：PR 3 / PR 4 同步升级全部 7 条存在风险的 manifest `waitFor` 为真实数据节点，并实行「先等数据节点、再等 `[aria-busy="true"]` 归零」两步等待，杜绝未挂载前空转。
*   **`skeleton.css` 经 `main.ts` 进入首屏入口**：限定只放原子类、`.pc-refreshing` 与首屏骨架样式，其余放组件 `<style scoped>`，PR 4 附改前/改后 `bundle-budget` 核对。

---

## Rollout & Verification Plan

### 1. 排期前提与分批节奏

1.  **基线就绪**：PR 5B（`#37`）与 PR 5C（`#38`）已合入 `main`（`71bf8a7`），可直接切分支按 `PR 1` → `PR 2` → `PR 3` → `PR 4` → `PR 5a` → `PR 5b` 顺序合入，每批保持 `knip` 零未引用死代码。
2.  **本地可复现基线**：在 PR 4 改动页面前，先落地 `tools/skeleton_check.mjs` 并在本地生产构建上采集一次改前基线，归档至 `docs/test-evidence/<YYYYMMDD>-skeleton-baseline/`，后续 PR 4 / PR 5a / PR 5b 直接对照该基线，替代单人线上未归档走查数据。

### 2. 任务派发与三层验证约束（遵循 [AGENTS.md](../../AGENTS.md) 规矩三）

> 执行时机：小段改动收尾跑一次 L1（免 Docker，不每改两行就跑）；大批量调整完成或合并前统一跑一次 L2；L3 仅在动到对应链路或发布前显式触发。不跨层：L1 不跑 `mvn verify`、全量截图与压测；合并前不跳过 L2。单测只测基础可用性与复杂不变量，禁止为凑覆盖率补逐字段赋值、空查询或简单透传测试；既有全量覆盖率门禁对象仅 `SlowSqlInterceptor`（后端 LINE 95%）与前端两个文件（`tools/style-guard/index.mjs`、`src/utils/tableDensity.ts`，行/分支/函数 95%），PR 增量 diff 覆盖率另按 `check-diff-coverage.mjs` 卡 80%。

*   **新增单测范围与运行约定**（Node 22 原生 `node --test`，使用相对路径 + `.ts` 后缀导入，须通过 `comment-guard/test-guard` 且确保 `frontend/src/utils/*.ts` 增量行覆盖 `>= 80%`；新增纯逻辑测试同步加入 `frontend/stryker.config.mjs` 内层单测列表）：
    *   `frontend/tests/allergy.test.mjs`（PR 1）：覆盖 `hasRealAllergy` 对 `null`、`""`、全角/标点（含 `、`）、`"无"`、`"暂无"`、`"无过敏"`、`"无已知过敏"` 及混合语句 `"无，但对青霉素过敏"`、`"无已知药物过敏，对鸡肉过敏"`；
    *   `frontend/tests/consult-governance.test.mjs`（PR 3）：覆盖 `resolveChatEmptyView` 全部 7 种 `ConsultConnState`、**正常已结束会话（`closed=true, moderated=false`）在 `HISTORY` 到达前返回 `'skeleton'`**、审核处置（`moderated=true`）返回 `'none'`、终态或重连且 `rowCount > 0` 返回 `'none'`（消息保留）；
    *   `frontend/tests/loading-phase.test.mjs`（PR 4）：覆盖 `resolveViewPhase` 全 5 态、`createViewLoader` 竞态丢弃旧响应、**首载失败后重试返回 `'initial'`（`loadedOnce` 仍为 `false`）**、刷新失败保留旧数据、`reset()` 复位；
    *   `frontend/tests/route-progress.test.mjs`（PR 4）：覆盖初值 `false`、`start` 幂等、`finish` 复位、**重叠导航（导航 A 被 B 取消时 `handleRouteAfterEach(cancelled)` 不提前复位）**与**守卫重定向后最终完成正确复位**；
    *   `frontend/tests/eslint-rules.test.mjs`（PR 4）：补充 `RouteProgressBar.vue`、`DoctorCardSkeleton.vue`、`routeProgress.ts`、`loadingPhase.ts` 禁导反例。
*   **L1（每批小段收尾，免 Docker）**：
    ```bash
    cd frontend
    npm run api:check && npm run typecheck && npm run lint && npm run style-guard && npm test
    ```
    PR 4 涉及首屏入口改动，小段收尾额外加跑 `npm run build && npm run bundle-budget`。
*   **L2（每批合并前统一门禁，不跳过）**：
    ```bash
    cd backend && mvn --batch-mode --no-transfer-progress verify
    cd frontend && npm run verify
    cd frontend && mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=lcov --test-reporter-destination=coverage/lcov.info "--test-coverage-include=src/utils/**/*.ts" "--test-coverage-include=src/stores/**/*.ts" "--test-coverage-include=src/api/**/*.ts" "tests/*.test.mjs"
    node tools/check-diff-coverage.mjs --lang ts --lcov frontend/coverage/lcov.info --min 80
    node tools/run-incremental-mutation.mjs --lang ts --mode advisory --min 70
    node tools/comment-audit-baseline.mjs --strict
    npx --yes jscpd
    node --test .github/scripts/*.test.mjs
    docker compose config -q
    node tools/screenshots.mjs
    ```
*   **L3（本地生产构建弱网自动化验证与录屏回归，必做）**：
    *   启动本地生产构建栈：`docker compose up -d --build --wait`；
    *   运行必做自动化脚本 `node tools/skeleton_check.mjs`（Playwright + CDP）：
        1.  **确定性硬断言（不通过即失败）**：① `2500 ms` 延迟下各抽样页静态标题、返回键与主 CTA 未被遮挡且可点击；② 后台表格首载不出现「共 0 条」与 `empty-text`，问诊室不出现假空态；③ `prefers-reduced-motion: reduce` 下 `.sk` `animationName === 'none'`；④ `250–300 ms` RTT / `38.7 KB/s` 下未缓存路由超 `150 ms` 显现 `RouteProgressBar`、取消旧导航不提前熄灭、导航完成即淡出；
        2.  **量化对照采样（写进摘要，不作易抖动 CI 硬门槛）**：通过 `PerformanceObserver('layout-shift')` 记录各抽样页 CLS 与首载/稳态容器高度差，与 PR 4 前本地基线做改前/改后对照；
    *   运行 `node tools/demo-video/build.mjs --skip-record --stage=keyframes` 验证录屏工具改造无回归；
    *   按 [AGENTS.md](../../AGENTS.md) 规矩二，将 `npm-verify.log`、改前/改后 `bundle-budget` 输出、L2 增量覆盖与变异测试摘要、`skeleton_check.mjs` 汇总 JSON 与弱网抽检截图归档至新目录 `docs/test-evidence/<YYYYMMDD>-skeleton-refactor/`，不修改任何历史证据目录。

---

## Out of Scope Follow-ups

以下非骨架走查发现移出本设计，供另建独立 Issue 与 PR 推进（改动稳态视觉后统一重跑 `node tools/screenshots.mjs` 更新 `docs/screenshots/`）：

| 编号 | 涉及文件（`frontend/src/`） | 现象记录 |
| :--- | :--- | :--- |
| **P1-2（头像）** | `components/DoctorCard.vue` | 已有 `avatarError` 首字兜底，但弱网图片下载期间尚未复用首字占位，可见半截解码 |
| **P1-3** | `views/admin/Dashboard.vue` | 预约状态分布环形图扇区标签与底部图例重叠（改动后需同步核对 `21-admin-dashboard.png`） |
| **P1-4** | `styles/admin.css`、`views/admin/{Dashboard,Doctors,Schedules,Appointments}.vue` | 后台单选/分段选中态沿用 `#ff385c` 白字（`3.5:1` 低于 WCAG AA `4.5:1`）；表格常规文字链与危险红紧邻、排班「停诊」残留橙色、医生评分列用橙色（对照 [design.md](../design.md) 色彩约定）；医生工作台 0 未读时「查看问诊 →」按钮颜色权重高于相邻 KPI 卡片 |
| **P2-1** | `components/DoctorCard.vue`、`styles/entry-el.css` | 小数评分半星按宽度裁切，1x 桌面屏边缘发虚 |
| **P2-2** | `styles/main.css`（`.pc-date-strip`） | Windows Chrome 桌面端显示默认粗灰原生滚动条 |
| **P2-3** | `components/PetPicker.vue`（`ageText`）、`views/client/MyPets.vue`（`age`） | 同一宠物年龄在挂号/发起问诊页显示「42 个月」、在宠物档案显示「3 岁 6 个月」，0 月龄与空值口径不一致，建议合并至 `utils/format.ts` |
| **P2-4** | `views/admin/Schedules.vue`、`views/admin/MySchedule.vue` | 排班日期列重复拼接日期；默认按最远未来日期倒序（如改自今天起升序需先核实是否涉及后端查询参数及更新 `23-admin-schedule.png` / `35-doctor-my-schedule.png`） |
| **O-1** | `views/client/Mine.vue`、`layouts/ClientLayout.vue` | `/me/*` 手机端顶部导航堆叠偏高；问诊卡片角标（未读消息条数）与底栏角标（未读会话数）口径不同 |
| **O-2** | `views/client/MyProfile.vue` | 页面无加载态，弱网下 `store.refresh()` 返回后调用 `fill()` 可能覆盖用户已填写的表单内容 |
