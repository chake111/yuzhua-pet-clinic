# 愈爪平台测试工程体系改造设计方案

*   **Author:** chake111
*   **Status:** Proposed
*   **Date:** 2026-11-30
*   **Codebase Baseline:** `main @ 8d20cfa`（后端 175 个主 `.java` 文件 / 35 个测试文件 / 188 个 `@Test`，拆分为 `166` 个 Surefire 用例〔含 `18` 个架构/注释/契约元测试〕+ `22` 个 Failsafe `*IT`；前端 `97` 个源码文件 / `19` 个测试文件，拆分为 `18` 个 `*.test.mjs`〔`85` 条 `node --test` 子测试〕+ `1` 个浏览器脚本 `payment-ticket.browser.mjs`；7 个 GitHub Workflows）
*   **References:** 仓外方法论笔记 `Vibe Coding 实战-测试工程总结.md`（覆盖「盲区补全、属性/蜕变测试与 TDD、分层反馈、变异不退化棘轮与可观测、安全前置与多模型交叉审计」五个实践维度）、[AGENTS.md](../../AGENTS.md)、[工程规范与门禁说明.md](../工程规范与门禁说明.md)、[code-quality-guardrails.md](code-quality-guardrails.md)

---

## Overview

本方案面向「愈爪|宠物医院预约与在线问诊平台」，在既有工程护栏（L1/L2/L3 验证分层、ErrorProne/NullAway、ArchUnit 10 条架构编号 / 12 个规则方法、ESLint 10 层模块禁导规则、PR 增量行覆盖 `>= 80%`、PIT/Stryker 增量变异及三异构模型注释审查）基础上，对照仓外方法论笔记《Vibe Coding 实战-测试工程总结》的五个实践维度，对测试工程体系实施定向改造。

改造目标不是堆砌固定样例或拉高全仓覆盖率，而是围绕**「真实缺陷检出能力、分层反馈效率、质量不退化、可观测可审计、安全前置」**五个维度补齐结构缺口：

1. **高风险边界补全、测试底座统一与防误部署止血**：前置扩充生产部署工作流排除路径；补齐后端未测安全/业务边界与容器级 WebSocket 集成测试；统一前端 5 个非 `test()` 脚本并直接测试 `src/api/http.ts`；清零存量文档/脚本漂移。
2. **定向引入属性测试（PBT）与蜕变测试（MT）并固化 TDD 协作规范**：在后端使用 JUnit 6 原生参数化生成器、在前端高组合空间纯规则模块小范围引入 `fast-check`，减少对固定样例的单一依赖，同时在协作规范中建立红灯先行与定期测试重构流程。
3. **显式白名单分级与双条件不退化变异门禁**：将依赖 `*IT` 的厚 Service 与未收敛的 9 个前端工具模块明确归入 Tier-2，仅对显式白名单 Tier-1 核心模块施行 PR 增量变异与双条件不退化棘轮（`scorePct >= floor && (scorePct >= baseline || survived <= baselineSurvived)`），消除 Stryker 超时与分母收缩假红，推进 `MUTATION_GATE_MODE` 切换至 `enforce`。
4. **五级分层反馈（L0–L4）与 CI 端到端回归**：明确 `L0 本地修改秒级 -> L1 本地局部免 Docker -> L2 PR 合并前完整门禁 -> L3 按需手动专项 -> L4 周期定时重型回归` 五层边界，将纯前端 Mock 浏览器测试移入前端作业、核心真实容器浏览器 E2E 纳入受控 PR CI。
5. **测试可观测性、安全扫描与离线多模型测试工程交叉审计**：复用既有覆盖率与变异解析器，联合共享 JUnit XML 解析输出慢测试与变异热点报告；接入 CodeQL（SAST）与 Trivy（SCA/密文/镜像）；从现有三异构 LLM 网关抽离共享客户端，交付离线/手动多模型交叉审计 CLI 输出分级审阅报告，由人工确认后再决策重构。

---

## The Problem

基于 `main @ 8d20cfa` 源码、CI 配置与 2026-11-27 / 2026-11-30 两轮归档证据（[SUMMARY.md](../test-evidence/20261127-guardrails-final/SUMMARY.md)、[l2-summary.md](../test-evidence/20261130-skeleton-refactor/l2-summary.md)）静态核查，当前测试工程存在六类具体问题：

### 1. 高风险安全与业务边界存在覆盖盲区，前端测试包装不统一

*   **后端缺口**：`FileStorageService`（图片魔数嗅探、目录前缀剥离与大小限制）、`WsHandshakeInterceptor`（Query/Header 鉴权、后台账号 403 拒绝、`AccountGuard` 校验与 `sessionId` 解析）、`ConsultDeliveryGuard`（`REQUIRES_NEW` 越权与封禁投递守卫）、`AdminUserService`（含 `changePassword` 递增 `token_version` 踢旧令牌）与 `StatsService` 均无独立单测或针对性集成测试；既有 8 个 `*IT` 全部覆盖 HTTP/Service/DB 链路，缺少基于真实 Tomcat WebSocket 连接的容器级 `*IT`。
*   **前端缺口**：`frontend/tests/` 下 18 个 `*.test.mjs` 中有 5 个文件（`business-rules.test.mjs`、`consult-governance.test.mjs`、`consult-send.test.mjs`、`http-error.test.mjs`、`schedule-period.test.mjs`）未使用 `node:test` 的 `test()` 包装，绕过了 `comment-guard/test-guard`（检查测试缺少有效断言与行为验证的自定义 ESLint AST 规则）的逐用例检查并降低了测试报告颗粒度；网络请求层 `src/api/http.ts` 因顶部使用 Vite `@/` 别名与无后缀导入而无法被 Node 22 直接测试（实测 `203` 个变异体击杀率为 `0%`）；薄状态壳 `src/stores/*.ts` 无直接单测。

### 2. 变异测试口径失真、耗时逼近超时上限，且门禁停留在观察态

*   **后端 PIT 与厚 Service 口径失真**：`backend/pom.xml` 排除了 `com.yuzhua.it.*`，而 `AppointmentService`、`DoctorScheduleService`、`ConsultService` 等厚 Service 的事务与并发主路径由 `*IT` 覆盖，导致 2026-11-27 增量基线实测 64 个目标类模式仅 `568/1349`（`42.11%`，耗时 `86s`），其中 `AppointmentService` + `DoctorScheduleService` 实测仅 `57%`。
*   **前端 Stryker 混杂与超时风险**：`frontend/stryker.config.mjs` 将 REST 声明层（`src/api/{admin,user,common}.ts`，`293` 变异体）、Pinia Store 壳（`84` 变异体）、DOM 壳（`244` 变异体）及 9 个低覆盖存量工具文件（`1,099` 变异体，其中 `dict.ts`、`medicalRecord.ts`、`schedule.ts` 击杀率 `0%`，`consultPanelState.ts` `45.45%`、`consultSocket.ts` `47.33%`）全部纳入变异。2026-11-27 涉及全部 27 个 TS 文件的全链极端样本实测 `805/2411`（`33.39%`，含 14 个 `0%` 文件共 `907` 个变异体），总耗时 `1052.61s`（17 分 28 秒），逼近 `.github/workflows/ci.yml` 中 `frontend` 作业 `timeout-minutes: 20` 上限。对比之下，纯逻辑模块均高于 `70%`：2026-11-27 实测 `tableDensity.ts` `97.75%`、`httpError.ts` `93.10%`、`noticeDraftRules.ts` `85.71%`、`demoPreset.ts` `79.17%`、`paymentDeadline.ts` `73.13%`、`idempotencyKey.ts` `71.43%`、`scheduleFormRules.ts` `70.93%`；2026-11-30 新增的 3 个模块实测 `allergy.ts` `97.87%`、`loadingPhase.ts` `94.74%`、`routeProgress.ts` `100.00%`。
*   **缺少分级门禁与不退化棘轮**：`MUTATION_GATE_MODE` 与 `COMMENT_GATE_MODE` 默认均仍为 `advisory`；除 `.guardrails/suppression-budget.json` 的抑制棘轮外，变异分数没有按模块分层的基线约束，核心纯逻辑模块分数回退不会被阻断。

### 3. 业务单测全部为固定样例，缺乏属性/蜕变验证与 TDD 流程约束

*   现有业务与规则单测全部为固定输入/输出的示例测试（另有后端 18 个架构/注释/OpenAPI 元测试及前端 ESLint/样式/预算元测试），未引入属性测试（PBT）或蜕变测试（MT）。对于存在输入组合或代数不变量的规则（如预约状态机迁移闭包、排班时段窗口与容量守恒、`tableDensity.ts` 宽度单调性、`allergy.ts` 归一化幂等性、加载序列号防竞态），固定样例容易遗漏边界组合。
*   `AGENTS.md` 虽要求「不变量与门禁先于功能落地」，但未定义面向 AI 协作的红灯先行 TDD 执行规程与定期测试重构检查点。

### 4. 分层反馈不完整：缺少周期重型层，浏览器 E2E 脱离 CI，且纯测试 PR 触发线上重部署

*   **无周期重型回归流水线**：仓库当前仅在 `comment-quality-gate.yml` 中有每周一的僵尸 TODO 巡检，没有统一周期重型 Workflow 承接全量变异、慢测试统计、镜像安全扫描与全量浏览器 E2E。
*   **浏览器 E2E 未接入 CI**：`tools/main_flow_browser.mjs`（主流程端到端浏览器验证，硬编码 `127.0.0.1:5197` 与 `msedge` 通道）与 `frontend/tests/payment-ticket.browser.mjs`（32 组响应式与错误态支付弹窗场景，100% Mock `/api/**`，硬编码 `msedge` 通道与默认 `5189` 端口）均仅在 L3 人工触发（而 `tools/skeleton_check.mjs` 已内置无头 `chromium` 回退但未公共化）；PR 阶段的 `.github/workflows/docker.yml` 只校验健康端点、种子图、Prometheus 指标与 nginx 拦截。
*   **纯测试/护栏变更误触发生产部署**：`.github/workflows/deploy.yml` 的 `paths-ignore` 未排除 `backend/src/test/**`、`frontend/tests/**`、`.guardrails/**`、`.github/**` 等非镜像构建路径，合入纯测试或门禁 PR 会触发生产镜像重建与线上滚动部署。

### 5. 缺少测试可观测性聚合与面向测试工程的独立语义审计

*   **耗时热点与重复执行未收口**：2026-11-27 `mvn-verify.log` 实测后端 Surefire 26 个测试类中，`CommentGuardrailsTest`（`6.579s`）、`ArchitectureRulesTest`（`5.756s`）与 `OpenApiContractTest`（`4.225s`）3 个元测试占去测试期约七成时间（同日 `mvn-test-l1.log` 中三者合计 `13.13s`，其余 23 类合计 `6.40s`，Maven 总耗时 `24.845s`）；2026-11-30 `npm-verify.log` 实测前端 `test:coverage` 总耗时 `35.18s`（2026-11-27 为 `24.73s`），首要瓶颈为 `eslint-rules.test.mjs`（6 条子测试累计 `33.86s`，最慢单条 `10.78s`），其次为 `api-schema-check.test.mjs`（`5.5s`）；且 `ci.yml` 前端作业当前重复执行了两遍全量 `node --test`。同时，工程缺少统一聚合脚本将慢测试 Top N 与变异存活热点输出为人机可读摘要。
*   **语义审计未覆盖测试质量本身**：现有三异构 LLM 网关仅审查代码注释，`.github/workflows/pr-agent.yml` 仅对单次 PR diff 做单模型初审，缺少独立于原实现上下文的多模型测试工程交叉审查与人工决策机制。

### 6. 缺少自动化安全扫描，且存在既有的文档、脚本与证据漂移

*   **安全扫描空缺**：仓库未接入依赖/配置/密文/镜像扫描（SCA）或代码级静态安全扫描（SAST）。
*   **5 项既有工程漂移**（4 项文档/脚本漂移 + 1 项压测证据缺口）：
    1. **k6 压测归档缺口**：2026-11-22 清理历史证据后，`docs/test-evidence/` 下缺少最新 k6 压测实测归档（`summary-race.json`、`summary-oversell.json`、`summary-steady.json`）；
    2. **`README.md:135` 证据索引滞后**：仍将 `20261127-guardrails-final` 标为最新证据，未补充 `20261130-skeleton-refactor`；
    3. **L2 清单与路径描述漂移**：`AGENTS.md` 的 L2 清单未同步 `ci.yml` 已执行的 TS diff 覆盖率与 TS 增量变异，且 `ci.yml` 与 `AGENTS.md` 均遗漏了仓库已有的 `.github/scripts/comment-gate.test.mjs`；`AGENTS.md` 与 `README.md:129` 均将 `frontend/tools/style-guard/index.mjs` 误写为 `tools/style-guard/index.mjs`；`docs/工程规范与门禁说明.md:95` 仍残留过时的「首屏 16 文件」（实为 20 文件）；
    4. **模型名记录不一致**：`docs/工程规范与门禁说明.md:24` 记录的三异构审查器第 3 路模型（R3：`mimo-v2.6-pro-ultraspeed`）与 `.guardrails/llm-gate-config.json:26`（`mimo-v2.6-flash`）不一致；
    5. **演示视频工具 `brand.js` 失效导入**：自前置 TS 迁移提交 `5ea80f0` 将 `brand.js` 重命名为 `brand.ts` 后，`tools/demo-video/build.mjs`、`compose/render-plan.mjs`、`record.mjs` 与 `storyboard.json` 仍硬编码引用 `frontend/src/brand.js`，导致 `--dry-run` 报错。

---

## Goals

1. **止血防误部署、补齐高风险测试盲区并统一前端测试底座**
   *   扩充 `.github/workflows/deploy.yml` 的 `paths-ignore`，使纯测试与门禁变更不触发生产镜像重部署。
   *   为 `FileStorageService`、`WsHandshakeInterceptor`、`ConsultDeliveryGuard`、`AdminUserService`（含 `changePassword`）、`StatsService` 补齐单测，并新增容器级 WebSocket 集成测试 `ConsultWebSocketIT`。
   *   将 `frontend/tests/` 剩余 5 个非 `test()` 文件迁移为标准 `node:test` 结构（配全局状态复位）；将 `src/api/http.ts` 改为相对 `.ts` 导入并新增 `frontend/tests/http.test.mjs` 直接覆盖请求构造、真实 `AbortController` 超时清理、401 重定向与信封解包。
2. **定向落地属性测试（PBT）与蜕变测试（MT）**
   *   后端基于 JUnit 6 原生 `@ParameterizedTest` + 可复现 `PBT_SEED` 生成器、前端在高组合空间纯规则模块小范围引入 `fast-check`（并在 `style-guard.test.mjs` 既有循环补 `tableDensity` 单调断言），支持固定种子回放反例与变异模式防抖动。
3. **建立显式白名单分级与双条件不退化变异门禁**
   *   建立前后端 Tier-1 显式白名单（厚 Service 与 9 个未收敛前端工具留 Tier-2），收紧 Stryker 默认范围以将常规小 PR 增量变异耗时压至 `<= 180s`。
   *   落地受 `CODEOWNERS` 保护的分级策略与基线文件，以双条件棘轮 `scorePct >= floor && (scorePct >= baseline || survived <= baselineSurvived)` 校验 Tier-1 模块不退化，经至少 2 个样本 PR 实测校准后将 `MUTATION_GATE_MODE` 切至 `enforce`。
4. **落地五级分层反馈（L0–L4）与 CI 浏览器 E2E 回归**
   *   统一并落地 `L0 本地秒级 / L1 本地局部 / L2 PR 门禁 / L3 按需专项 / L4 周期重型` 五级验证边界；后端元测试打 `@Tag("meta")`，前端元测试统一迁入 `frontend/tests/meta/`，并合并 `ci.yml` 重复执行的两遍 `node --test`。
   *   抽取跨平台浏览器启动辅助与单一 Playwright 缓存复合动作：`payment-ticket.browser.mjs` 迁入 `ci.yml` 前端作业免 Docker 条件运行；`docker.yml` 按路径条件对 UI/契约 PR 运行 `main_flow_browser.mjs --standalone` 并归档失败 Trace/截图。
5. **建立轻量测试可观测性报告体系**
   *   复用既有覆盖率/变异解析器与共享 JUnit XML 解析，产出结构化 `metrics.json` 与 `metrics.md`（慢测试 Top 10、模块变异分及相对基线 Δ、存活变异热点行号、Tier-1 零覆盖提示），写入 CI Step Summary 与周期报告。
6. **建立离线多模型测试工程交叉审计与人工决策机制**
   *   从仓库现有注释门禁抽离零依赖共享 LLM 客户端，构建面向测试工程的离线/手动多模型审阅 CLI（`tools/audit-tests-llm.mjs`）：三模型隔离实现上下文评估测试有效性、弱断言与冗余用例 -> 确定性聚类汇总并给出「保留 / 修改 / 重写 / 合并 / 删除」分级建议 -> 仅输出审阅报告供人工确认，不阻塞 PR 也不自动修改仓库代码。
7. **接入自动化安全扫描、固化 TDD / 重构规范并清零漂移**
   *   接入 CodeQL（SAST）与 Trivy（`trivy fs` 阻断有补丁 `CRITICAL` 与非白名单密文、`HIGH` 与 `misconfig` 输出 SARIF 告警；周期任务跑 `trivy image`）。
   *   在 `AGENTS.md` 与 `docs/工程规范与门禁说明.md` 中固化 AI 协作红灯先行 TDD 规程与定期测试重构触发线；在 Phase 1 清零 4 项文档/脚本漂移，在 Phase 5 补跑最新 k6 压测归档并回写 `README.md`。

---

## Non-Goals

*   **不修改生产数据模型与对外契约**：不改变 MySQL 表结构或已消费的 HTTP REST / WebSocket JSON 线格式；测试暴露出的存量生产缺陷（如 `WsHandshakeInterceptor.asLong` 对超长数字未捕获 `NumberFormatException`）另立独立修复 PR，不与测试基础设施改造混同，也不为适配 PIT 拆解生产核心事务 Service。
*   **不更换前端测试运行时**：不引入 Vitest、Jest 或 `@vue/test-utils`；继续坚持 Node `>= 22.22.2` 原生 `node --test` 与 `<= 85.00 KB gz` 首屏包体预算。
*   **不设全仓一刀切覆盖率/变异硬门槛，不为薄 Store 补单测**：不为纯 VO/DTO/Entity、API 声明文件、依赖 `*IT` 的厚 Service 或薄 `src/stores/*.ts` 强行补写无意义 Mock 单测刷分（`src/stores/*.ts` 归 Tier-2，由 diff 行覆盖与浏览器 E2E 兜底）。
*   **不改动既有 `COMMENT_GATE_MODE` 切态计划**：既有注释语义门禁的 `advisory -> enforce` 切态属独立注释治理轨道，不在本次测试工程改造中强行捆绑。
*   **不让 AI 自动删改测试或自审放行门禁**：多模型交叉审计不自动修改仓库代码；任何测试删除、门禁阈值调整或基线回滚均须人类维护者评审确认。
*   **不建设线上混沌工程或分布式压测集群**：性能压测继续依托 `tools/load/` 隔离容器栈运行。

---

## Open Questions

实施前仅保留两项须经 Stage 0 Spike 实测确认的技术兼容性未知项：

*   **`SPK-T1`（CodeQL `java-kotlin` × JDK 25 + ErrorProne）**：在临时分支实测 GitHub Hosted Runner 最新 CodeQL `java-kotlin` Extractor 对 JDK 25 默认 `mvn compile` 的兼容性；仅当实测证实与 ErrorProne 注解处理器冲突时，才按 `<profile id="codeql">`（`combine.self="override"`）剥离 `-Xplugin:ErrorProne`。
*   **`SPK-T2`（Linux `ubuntu-latest` 无头 Chromium × Compose `127.0.0.1:8088`）**：实测锁定版本的 Playwright Chromium 与复合缓存动作在 CI 中稳定跑通 `payment-ticket.browser.mjs`（静态服务）与 `main_flow_browser.mjs --standalone`（Compose 栈）的耗时与稳定性。

---

## Critical User Journeys (CUJs)

### CUJ 1：开发者 / AI Agent 按 TDD 与五级分层流交付新功能

*   **Given**：本地工作区基于最新 `main`，开发者或 AI Agent 准备在后端或前端新增一条业务规则。
*   **When**：先编写针对不变量的失败单测（含必要的参数化/属性/蜕变断言），运行 `L0` 秒级快速单测确认红灯；编写实现直至 `L0` 转绿；收尾时运行 `L1` 与 `L2` 验证并提交 PR。
*   **Then**：`L0` 反馈仅执行纯业务快速单测而不被全仓元测试或变异测试拖慢；`L2` PR CI 自动校验增量行覆盖 `>= 80%`、Tier-1 模块变异分数满足双条件棘轮、且 `trivy fs` 无有补丁 `CRITICAL` 漏洞或密文泄露，验证通过后合入。

### CUJ 2：高风险安全边界、前端交互或核心不变量被破坏时的拦截

*   **Given**：某次提交破坏了图片上传魔数检查、WebSocket 握手鉴权、排班容量守恒、前端请求超时清理、前端页面交互流程，或引入了硬编码密文/严重依赖漏洞，或删弱了 Tier-1 断言。
*   **When**：提交触发本地 `L0/L1` 检查与 `L2` PR CI（`ci.yml`、`docker.yml`、`security.yml`）。
*   **Then**：对应边界单测/`ConsultWebSocketIT`、不变量测试、Tier-1 双条件变异棘轮、`ci.yml` 中的 `payment-ticket.browser.mjs`、`docker.yml` 中条件触发的 `main_flow_browser.mjs --standalone`（附失败 Trace 与截图）或 `security.yml` 的 `trivy fs` 立即失败并指出缺陷位置，阻止问题代码合入 `main`。

### CUJ 3：周期定时重型回归与测试可观测性产出

*   **Given**：`L4` 周期定时 Workflow 按计划在 `main` 最新提交上启动（或在变更检测确认主干有新提交时触发重型作业）。
*   **When**：并行作业分别运行全量后端验证与 PIT、全量前端验证与 Stryker（Tier-1 + Tier-2）、全栈 Compose 浏览器 E2E（含 `skeleton_check.mjs`）与 `trivy image`，汇聚作业在 `if: always()` 下运行 `collect-test-metrics.mjs`。
*   **Then**：自动生成并归档 `metrics.json` / `metrics.md`（慢测试 Top 10、模块变异得分与相对基线 Δ、存活变异热点、漏洞摘要与 E2E 失败 Trace），若 Tier-1 变异退化、E2E 失败或存在阻断级镜像漏洞则以 Actions 失败告警，且不阻塞白天 PR 合并。

### CUJ 4：多模型测试工程交叉审计与人工决策重构

*   **Given**：项目完成一轮功能迭代或到达定期测试重构节点，维护者希望识别低价值、重复、脆弱或仅测 Mock 交互的测试。
*   **When**：维护者触发多模型测试工程交叉审计，三个异构模型在隔离原实现上下文的条件下分别审查目标测试集与可观测热点，再经裁判阶段合并去重并给出分级处置建议。
*   **Then**：产出供人类审阅的结构化审计报告（标注文件、行号、原因与处置类别：保留/修改/重写/合并/删除）；维护者人工确认后，按确认清单发起测试重构 PR 并校验变异与覆盖指标不退化。

---

## Technical Plan (Architecture)

### 1. 五级分层反馈总览（L0–L4）与数据流

将现有 `L1/L2/L3` 体系正式扩展为统一的五级分层模型（新增 `L0 本地修改秒级` 与 `L4 周期定时重型`，保留 `L3 按需手动隔离专项`），各层边界互不重叠：

```text
+-----------------------------------------------------------------------------------+
| L0 本地修改秒级（目标测试期 <= 10s，免 Docker，频繁触发）                          |
|  - 后端: mvn test -DexcludedGroups=meta (跳过 3 个 @Tag("meta") 全仓元测试)       |
|  - 前端: npm run test:fast (仅跑 tests/*.test.mjs，跳过 tests/meta/*.test.mjs)    |
+----------------------------------------+------------------------------------------+
                                         v
+-----------------------------------------------------------------------------------+
| L1 本地功能收尾（免 Docker，全量静态检查与单测）                                  |
|  - 后端: mvn test (全量业务/安全/不变量单测 + 3 类全仓元测试 + Checkstyle/EP)     |
|  - 前端: api:check + typecheck + lint + style-guard + deadcode + test:coverage    |
+----------------------------------------+------------------------------------------+
                                         v
+-----------------------------------------------------------------------------------+
| L2 PR 合并前必过门禁（GitHub Actions，分钟级）                                    |
|  1) ci.yml:                                                                       |
|     - backend: mvn verify (全量单测 + 元测试 + 容器*IT + JaCoCo)                  |
|                -> diff 行覆盖>=80% -> Tier-1 增量 PIT 双条件棘轮 -> 指标摘要      |
|     - frontend: 单次多 reporter node --test (覆盖率+LCOV+JUnit) -> diff>=80%      |
|                 -> Tier-1 增量 Stryker 双条件棘轮 -> 构建+包体预算                |
|                 -> payment-ticket.browser.mjs (静态服务免 Docker)                 |
|                 -> npm ci(.github/scripts) + 脚本单测 -> 指标摘要                 |
|     - cross-stack: 注释基线 --strict + jscpd<=3%                                  |
|  2) docker.yml (单必过检查 compose-build-and-smoke):                              |
|     - 全 PR 跑 Compose 构建 + 健康/种子图/Prometheus 拦截轻量探活                 |
|     - 路径命中 UI/契约/SQL 集合 -> 条件运行 main_flow_browser.mjs --standalone    |
|  3) security.yml (PR): trivy fs (有补丁 CRITICAL + 非白名单密文阻断, HIGH/misconfig 告警) |
|  4) comment-quality-gate.yml: 三异构 LLM 注释审查（既有）                         |
+----------------------------------------+------------------------------------------+
                                         v
+-----------------------------------------------------------------------------------+
| L3 按需手动隔离专项（大改、定期重构或发版前显式触发）                             |
|  - 隔离栈 k6 并发/稳态压测 (tools/load/run-load.sh, run-steady.sh)                |
|  - 本地 Windows 基准机 32 张像素级截图基线 (tools/screenshots.mjs)                |
|  - 隔离栈完整含 DB 时间回拨检查 (tools/main_flow_check.mjs --config)              |
|  - 离线多模型测试工程交叉审计 CLI (tools/audit-tests-llm.mjs -> 审阅报告)         |
+----------------------------------------+------------------------------------------+
                                         v
+-----------------------------------------------------------------------------------+
| L4 周期定时重型回归（scheduled-quality.yml + security.yml 定时，不阻塞 PR）       |
|  - 并行: backend 全量 verify+PIT | frontend 全量 verify+Stryker(T1+T2)            |
|          | Compose 全量 E2E(含 skeleton_check.mjs) + trivy image                  |
|  - 汇聚 (if: always()): collect-test-metrics.mjs --lang all -> JSON/MD 报告       |
|  - 定时 CodeQL (push: [main] + 每周)                                              |
+-----------------------------------------------------------------------------------+
```

*   **L0 本地秒级拆分机制**：后端为 `ArchitectureRulesTest`、`CommentGuardrailsTest`、`OpenApiContractTest` 标注 JUnit 6 `@Tag("meta")`；前端将 5 个耗时元测试统一迁入 `frontend/tests/meta/`，使 `test:fast` 与 Stryker 通过目录约定自动过滤，消除多处手工测试清单维护。

### 2. 高风险覆盖盲区补齐与前端单测底座统一

*   **后端高风险盲区与容器级 WebSocket `*IT`**：补齐 `FileStorageService`、`WsHandshakeInterceptor`、`ConsultDeliveryGuard`、`AdminUserService`（含 `changePassword`）与 `StatsService` 的独立单测，并新增继承 `MySqlITSupport` 的 `ConsultWebSocketIT` 验证真实 Tomcat WebSocket 握手鉴权、消息收发（`MSG`/`ACK`）以及停用关连（`1008`）与处置退房（`MODERATION`）两类投递守卫行为。
*   **前端单测底座统一与 `http.ts` 直接可测化**：
    *   将剩余 5 个未包装脚本统一改写为标准 `node:test` 用例结构（配全局桩与状态复位），纳入 `comment-guard/test-guard` 逐用例检查并输出细粒度耗时。
    *   经源码核查，`toast.ts` 已有无 DOM 保护、`token.ts` 仅调用期访问 `localStorage`，且 `tsconfig.app.json` 已开启 `allowImportingTsExtensions`。直接将 `frontend/src/api/http.ts` 顶部改为相对 `.ts` 导入（参照既有 `consultSocket.ts` 模式）并新增 `frontend/tests/http.test.mjs`，无需拆分独立纯逻辑文件，零新增源文件与白名单联动，一次性覆盖 `http.ts` 的 203 个 `0%` 变异体与真实 `AbortController` 超时清理。

### 3. 定向属性测试（PBT）与蜕变测试（MT）

仅为具备明确不变量或组合空间的规则模块引入属性/蜕变验证，不泛化到 CRUD 透传，且统一防范变异测试下的 Shrinking 耗时放大与随机种子抖动：

*   **后端（零新引擎依赖）**：仓库后端运行在 Spring Boot `4.1.3` + **JUnit Platform `6.0.3`**（`junit-jupiter 6.0.3`）。采用 JUnit 6 原生 `@ParameterizedTest` + `@MethodSource` + 基于 `PBT_SEED` 的确定性 `SplittableRandom` 生成器辅助类（变异模式下自动收紧样本数），验证排班容量守恒与扩容单调蜕变、预约状态迁移白名单闭包与号源回补、文件扩展名/魔数安全落盘防目录逃逸及统计窗口裁剪单调性。
*   **前端（小范围 `fast-check` + 确定性穷举）**：`tableDensity.ts` 直接在 `frontend/tests/style-guard.test.mjs` 既有 `450..1800` 逐像素循环中补宽度单调性与边界断言；在 `devDependencies` 引入 `fast-check`（零打入生产包），经统一辅助模块读取 `PBT_SEED`（检测 `STRYKER_MUTATOR_RUNNER` 时自动设 `endOnFailure: true` 与 `numRuns: 30`），覆盖 `allergy`（限定 `EDGE_PUNCTUATION` 及其 NFKC 噪声蜕变与防漏报单调性）、`loadingPhase`（乱序响应序列号丢弃与刷新保底数据）以及 `scheduleFormRules` / `paymentDeadline` 时间窗口不变量。

### 4. 显式白名单分级变异与双条件不退化棘轮

*   **三层模块显式分级（`.guardrails/mutation-policy.json`，受 `CODEOWNERS` 保护）**：

    | 层级 | 后端模块范围（精确路径优先于目录排除） | 前端模块范围（显式白名单） | PR（L2）策略 | 周期（L4）策略 |
    | :--- | :--- | :--- | :--- | :--- |
    | **Tier-1（核心不变量与安全）** | `security/**`、`websocket/**`、`task/**`、`common/**`、`config/SlowSqlInterceptor.java`、`service/FileStorageService.java`、`service/StatsService.java`、`service/AdminUserService.java` | 11 个纯逻辑与传输模块：`allergy.ts`、`demoPreset.ts`、`http.ts`、`httpError.ts`、`idempotencyKey.ts`、`loadingPhase.ts`、`noticeDraftRules.ts`、`paymentDeadline.ts`、`routeProgress.ts`、`scheduleFormRules.ts`、`tableDensity.ts` | **强阻断**：仅对 PR 改动的 Tier-1 模块执行增量变异，逐模块校验双条件棘轮 | 全量 Tier-1 棘轮校验 + 趋势归档 |
    | **Tier-2（集成与待收敛层）** | `controller/**`、依赖 `*IT` 的厚事务/CRUD `service/**`（含 `AppointmentService`、`DoctorScheduleService`、`ConsultService` 等） | `src/stores/*.ts`、4 个 DOM 壳（`toast`/`messageBox`/`deptIcons`/`listScroll`）及 9 个尚未收敛的 `src/utils/*.ts`（`consultPanelState`/`consultSocket`/`format`/`imageGalleryState`/`imageViewer`/`token`/`dict`/`medicalRecord`/`schedule`） | 跳过变异；由 diff 行覆盖 `>= 80%`、`*IT` 与浏览器 E2E 兜底 | 全量观测采集热点（不阻断） |
    | **Tier-3（永久排除层）** | `vo/**`、`dto/**`、`entity/**`、`props/**`、`domain/enums/**`、`package-info.java` | `src/api/{admin,user,common}.ts`、`src/api/{schema.d.ts,types.ts}`、`*.d.ts` | 永久排除 | 永久排除 |

*   **双条件不退化棘轮（`.guardrails/mutation-baseline.json`，受 `CODEOWNERS` 保护）**：
    *   模块粒度统一为仓库相对文件路径（后端 `.java` 类路径，PIT 按 `<mutatedClass>` 剥离 `$...` 内部类后缀聚合到主类；前端 `.ts` 文件路径）；`KILLED` 与 `TIMED_OUT` 均计击杀；分数比较统一采用向下截断两位小数（`Math.floor(killed * 10000 / total) / 100`），避免四舍五入引发零改动自失败。
    *   判定公式：`scorePct >= floor && (scorePct >= baseline || survived <= baselineSurvived)`（新纳入 Tier-1 且无基线条目时按 `floor = 70` 校验）。删减已击杀冗余代码导致分母缩小时，只要未新增存活变异体（`survived <= baselineSurvived`）即自动放行；合规新增功能伴随个别等价变异体只要保持 `scorePct >= baseline` 亦不误拦；弱断言或漏测新分支同时拉低分数且增加存活数必阻断。
    *   基线随阶段里程碑由维护者 PR 人工抬升；任何下调基线、删除模块键、下调 `floor` 或将 Tier-1 降层均须经 `CODEOWNERS` 与人类维护者 `guardrail:budget-approved` 审批。
*   **Stryker 性能控制与工具解耦**：将 `frontend/stryker.config.mjs` 默认 `mutate` 收缩至 Tier-1 白名单（较 2026-11-27 的 2,411 个变异体剔除 `1,720` 个 Tier-2/Tier-3 变异体），不再维护易漂移的手工「模块 -> 测试」映射表（纯逻辑测试集全跑约 `1.5s`，单文件 PR 常规改动仅 20–230 变异体）；将 `stryker.config.mjs` 全局 `thresholds.break` 设为 `null` 并移除 PIT 聚合 `-DmutationThreshold`，由 `run-incremental-mutation.mjs` 独占逐模块判定权（L4 周期模式通过 CLI `--mutate` 显式覆盖传入 Tier-1 + Tier-2 列表）。

### 5. CI 浏览器 E2E 分层与周期重型流水线

*   **共享浏览器底座与缓存复用**：从 `tools/skeleton_check.mjs` 下沉 `tools/lib/playwright-launch.mjs`（按平台默认 Linux 原生无头 Chromium / Windows `msedge`，统一失败 Trace 与截图落盘），并抽取单一复合动作 `.github/actions/setup-playwright/action.yml` 锁定 Playwright 版本与缓存键，避免多条工作流缓存漂移。
*   **浏览器测试按真实依赖分层**：
    *   100% Mock `/api/**` 的 `payment-ticket.browser.mjs` 脱离 Docker，直接放进 `ci.yml` `frontend` 作业在静态构建产物上运行，免除全栈容器构建等待；
    *   `docker.yml` 维持单一必过作业 `compose-build-and-smoke`：非 UI PR 保持现有轻量健康/种子图/Prometheus/nginx 探活（不再强行改造强依赖 `mysql` 时间回拨且不含 WS 的 `main_flow_check.mjs`，后端写链路与 WS 由 `ci.yml` 8 个 `*IT` + `ConsultWebSocketIT` 兜底）；命中 UI/契约/SQL 影响集或手动触发时，运行 `main_flow_browser.mjs --standalone`（指向 Compose `8088` 端口，失败上传 Trace 与截图 Artifact）。
    *   本地 Windows 基准机的 32 张像素级 `tools/screenshots.mjs` 保留在 `L3`。
*   **周期重型回归（`.github/workflows/scheduled-quality.yml`）**：采用每周日 03:00 UTC + `workflow_dispatch`（或首步检查 `main` 最近周期无新提交即跳过编译/变异/E2E，避免单人仓每日空转），拆分为 3 个并行采集作业（`backend-heavy`、`frontend-heavy`、`e2e-and-image-scan`）+ 1 个 `if: always()` 汇聚作业（`report-and-verdict`），单次墙钟耗时控制在 `<= 25 min` 内且单步失败不截断观测产出。

### 6. 自动化安全扫描架构

*   **`.github/workflows/security.yml`**：
    *   **PR 阶段（快速阻断）**：运行 `trivy fs`（`vuln,misconfig,secret`），配合受 `CODEOWNERS` 保护的 `.trivy.yaml` 精确排除不可修改的 `JwtUtils` 历史弱密钥黑名单与非生产测试/CI 口令文件；阻断条件为 `CRITICAL`（严重）有补丁漏洞与非白名单 `secret` 命中，`HIGH`（高危）、无补丁漏洞与 `misconfig` 输出 SARIF 告警不阻断（fork PR 跳过 SARIF 上传保留退出码阻断）。
    *   **主干与周期阶段（深层分析）**：CodeQL（`java-kotlin` 与 `javascript-typescript`）在 `push: [main]`、每周定时与 `workflow_dispatch` 上运行并上传 SARIF（仅当 `SPK-T1` 实测默认编译与 ErrorProne 冲突时才启用受防绕过保护的 `<profile id="codeql">`）；`trivy image` 统一在 `scheduled-quality.yml` 扫描 `yuzhua-backend:local` 与 `yuzhua-web:local`，避免在 `docker.yml` 重复扫描与扩权。
    *   **CVE 豁免治理**：当前仓库待豁免 CVE 为 0，暂不自建 `.trivyignore.yaml` 校验脚本，仅在 `.github/CODEOWNERS` 预置 `/.trivyignore.yaml @chake111`，待实际出现待豁免 CVE 时直接使用 Trivy 原生 `expired_at` 自动失效与 `statement` 机制。

### 7. 轻量测试可观测性聚合体系

*   **统一采集脚本 `tools/collect-test-metrics.mjs`**：
    *   复用 `tools/check-diff-coverage.mjs`（`parseJacocoXml`/`parseLcov`）与 `tools/run-incremental-mutation.mjs`（PIT/Stryker 解析器），外加一套共享 JUnit XML 解析器统一解析后端 Surefire/Failsafe `TEST-*.xml` 与前端原生 `--test-reporter=junit` 产物（合并 `ci.yml` 前端重复执行的两次 `node --test` 为单次多 reporter 执行）。
    *   支持单端模式（`--lang java|ts` 供 `ci.yml` 隔离作业写入 Step Summary）与全端模式（`--lang all` 供 `L4` 汇聚作业产出 `output/test-metrics/metrics.json` 与 `metrics.md`），列出慢测试 Top 10、各模块行覆盖与变异分及相对 `.guardrails/mutation-baseline.json` 的 Δ 变化、存活变异行号热点与 Tier-1 零覆盖提示。

### 8. 离线多模型测试工程交叉审计与裁判汇总

不新增 PR 阻断型 `pull_request_target` 工作流，而是从既有 `.github/scripts/comment-review-gate.mjs` 抽离零第三方依赖的共享 LLM 客户端（`.github/scripts/lib/llm-client.mjs`），复用 `.guardrails/llm-gate-config.json`（`R1: deepseek-flash`、`R2: qwen3.8-flash`、`R3: mimo-v2.6-flash`）构建按需运行的离线审计 CLI（`tools/audit-tests-llm.mjs`）：

```text
目标测试文件 / git diff + 可选 metrics.json（慢测试与存活变异热点）
        |
        v
[切片抽取] (复用 tools/comment-audit-baseline.mjs 的 scanCodeLexical)
  - 抽取目标测试函数切片并附加对应被测签名与热点线索（无原实现对话历史）
        |
        v
[独立上下文并发分发] (复用 .github/scripts/lib/llm-client.mjs)
        +-------------------+-------------------+
        |                   |                   |
        v                   v                   v
  Reviewer R1          Reviewer R2         Reviewer R3
(deepseek-flash)     (qwen3.8-flash)    (mimo-v2.6-flash)
        |                   |                   |
        +-------------------+-------------------+
                            |
                            v
       [确定性结构校验 + 聚类汇总 tools/audit-tests-llm.mjs]
       - 审查维度: WEAK_OR_EMPTY_ASSERTION / TAUTOLOGY_MOCK_ONLY /
                  DUPLICATE_COVERAGE / MISSING_BOUNDARY_INVARIANT / FLAKY_OR_SLOW_PATTERN
       - Rubric 豁免: 校验入站/出站协议载荷与状态迁移的交互测试不判无效 Mock 测试
       - 按 (file, line_overlap ±3) 聚类三方 Findings，标注共识票数（1/3、2/3、3/3）
       - 输出分级处置建议: KEEP / MODIFY / REWRITE / MERGE / DELETE
       - 落盘 output/test-audit/audit-report.md & audit-report.json（只读输出，供人工确认重构）
```

*   **职责分工**：PR 阶段的实时防线由确定性 L1 空断言 AST 规则（`CommentGuardrailsTest`、`comment-guard/test-guard`）、PR diff 行覆盖 `>= 80%` 与 Tier-1 双条件变异棘轮承接；`tools/audit-tests-llm.mjs` 专注阶段迭代后或定期测试重构节点的跨文件冗余与测试结构深审，零 PR 延迟、零并发密钥争抢，最终删改全部经人类维护者决定。

### 9. TDD 协作规程、定期重构机制与存量漂移收口

*   **规范固化**：在 `AGENTS.md` 规矩三与 `docs/工程规范与门禁说明.md` 中补充：
    1. 五级验证命令（`L0 / L1 / L2 / L3 / L4`），补齐此前遗漏的 TS diff 覆盖率、TS 增量变异与 `.github/scripts/*.test.mjs`；
    2. AI 协作 TDD 规程：新增业务规则/修复缺陷前先写失败测试并在 `L0` 下观察红灯输出后再实现，禁止先实现后照实现补绿灯单测；
    3. 定期测试重构触发线：结合多模型审计报告与 `metrics.md` 慢测试/存活热点，对持续超阈慢测试与确认冗余用例分批清理并校验变异棘轮不降。
*   **存量漂移分期清零**：Phase 1 一次性清零 4 项文档/脚本漂移（含 4 个 `tools/demo-video/` 文件的 `brand.ts` 修复、路径与模型名校正、以及 `README.md:135` 补入 `20261130-skeleton-refactor`）；Phase 5 在隔离栈补跑 k6 压测归档并回写 `README.md`。

### 10. 分阶段可独立合入的演进路线

按依赖顺序拆为 **Stage 0 Spike（2 项）+ Phase 1 ~ Phase 6**（每个阶段对应一个经 `yuzhua-ai-bot`——用于规避 `main` 分支保护下维护者自审死锁的受限 Bot 账号——创建的独立小 PR）：

1. **Stage 0 Spike**：`SPK-T1`（CodeQL × JDK 25 默认编译实测）、`SPK-T2`（Linux 无头 Chromium + 复合缓存动作实测）。
2. **Phase 1（防误部署止血 + 4 项漂移收口 + 前端测试统一 + `http.ts` 直测 + L0 秒级拆分）**：扩充 `deploy.yml` `paths-ignore`、修 4 个 `demo-video` 文件、统一 5 个前端非 `test()` 文件、`http.ts` 改相对 `.ts` 导入 + `http.test.mjs`、加 `@Tag("meta")` 与 `tests/meta/`。
3. **Phase 2（后端高风险安全/业务盲区 + 容器级 WebSocket `*IT`）**：补齐 5 个核心服务/守卫单测与 `ConsultWebSocketIT`。
4. **Phase 3（定向属性测试 PBT 与蜕变测试 MT）**：后端 JUnit 6 原生 `@ParameterizedTest` + `PbtSupport`；前端 `style-guard.test.mjs` 补单调断言 + 3 个纯规则模块小范围接入 `fast-check`。
5. **Phase 4（白名单 Tier-1 双条件变异棘轮 + 轻量测试可观测聚合）**：落地 `.guardrails/mutation-policy.json` / `mutation-baseline.json`、升级 `run-incremental-mutation.mjs`、收紧 `stryker.config.mjs`、新增 `collect-test-metrics.mjs`、合并 `ci.yml` 重复前端单测并补 `.github/scripts` 依赖，2 个样本 PR 校准后切 `MUTATION_GATE_MODE=enforce`。
6. **Phase 5（CI 浏览器 E2E 分层 + CodeQL/Trivy 安全扫描 + 周期重型流水线 + k6 归档）**：抽取 `playwright-launch.mjs` 与 `setup-playwright` 复合动作、`payment-ticket.browser.mjs` 迁入 `ci.yml`、`docker.yml` 条件跑 `main_flow_browser.mjs`、上线 `security.yml` 与 `scheduled-quality.yml`，并补跑 k6 归档回写 `README.md`。
7. **Phase 6（共享 LLM 客户端抽离与离线多模型测试工程审计 CLI）**：从 `comment-review-gate.mjs` 抽离零依赖 `.github/scripts/lib/llm-client.mjs`，交付 `tools/audit-tests-llm.mjs`、审查 Rubric、配套单测与文档使用规范，不新增 PR 阻断门禁。

---

## Alternatives Considered

以下备选方案在架构权衡中经逐项评估后否决：

### Alternative A1：仅做缺口补齐与既有门禁收敛

*   **Pros**：不引入属性/蜕变测试或周期回归/安全扫描流水线，改动面最小，短期维护成本最低。
*   **Cons**：所有业务测试仍局限于人工枚举的固定样例，无法系统捕获输入组合边界；缺少自动化 SAST/SCA 导致依赖漏洞与误提交密文无门禁拦截；缺少真实浏览器 PR 回归，页面交互退化只能靠人工发现。
*   **Reason for Rejection**：在安全扫描、输入空间边界检出与页面级回归拦截三个维度均存在结构缺口，仅修补既有门禁无法覆盖高发故障模式。

### Alternative A2：补齐缺口并加入安全扫描与周期流水线，但不做 CI 浏览器 E2E 与多模型测试审计

*   **Pros**：避免维护 CI 浏览器缓存与外部 LLM 调用，流水线稳定度高、CI 耗时低。
*   **Cons**：前端页面 DOM 渲染断裂、支付弹窗响应式错乱等 UI 级回归在 PR 合并前无自动化拦截；仅靠行覆盖率与局部变异无法在周期巡检中识别低价值、重复或过度 Mock 的测试资产。
*   **Reason for Rejection**：前端关键交互入口（主流程与支付弹窗）的回归成本高，且测试资产随 AI 迭代容易膨胀劣化，需通过受控 CI E2E 与独立测试语义审计加以约束。

### Alternative B1：PR 阶段仅卡行覆盖棘轮 + 周期全量变异棘轮与告警

*   **Pros**：PR CI 零变异耗时，配置最简。
*   **Cons**：变异退化延后到合并后的周期任务才暴露，无法事前阻断弱断言合入 `main`；多 PR 叠加合入后事后归因与清理告警队列的维护成本高。
*   **Reason for Rejection**：对已收敛的 Tier-1 核心纯逻辑模块，收紧范围后的 PR 增量变异本身耗时可控，事前阻断优于事后归因。

### Alternative B2：PR 阶段按变异体量限额阻断 + 超限大 PR 自动降级周期复核

*   **Pros**：常规小 PR 事前阻断，同时防止单次跨多文件重构 PR 触发 20 分钟超时。
*   **Cons**：需额外维护变异体量估算、PR 降级状态标记与周期补跑核验三段状态机，活动部件多、排障复杂；阈值过低退化为 Alternative B1，阈值过高则无实际作用。
*   **Reason for Rejection**：在 Tier-1 白名单收缩（剔除 `1,720` 个非核心变异体）与小 PR 拆分约束下，单文件常规 PR 变异耗时已在数十秒至 3 分钟预算内，无需引入双路径降级状态机。

### Alternative B3：拆解后端三大厚 Service（`AppointmentService`/`DoctorScheduleService`/`ConsultService`）为纯规则类进 Tier-1

*   **Pros**：可将厚 Service 内的状态迁移与校验分支纳入 PIT 单测变异强阻断，提升后端 Tier-1 覆盖面。
*   **Cons**：三类刚完成复杂度收敛，核心不变量位于数据库行锁、唯一约束幂等与事务提交顺序；仅为适配 PIT 排除 `*IT` 而重写生产交易代码超出测试改造边界，且存在「纯规则 PIT 通过但外层事务接线失配」的新风险面。
*   **Reason for Rejection**：违背不借测试基础设施改造重构生产核心交易代码的原则；厚 Service 归 Tier-2 由 Testcontainers `*IT` + 80% diff 行覆盖 + k6 并发压测守护更具性价比。

### Alternative C1：每个 PR 的 `docker.yml` 无条件必跑全部浏览器 E2E

*   **Pros**：无需维护路径过滤规则，不存在路径漏配风险。
*   **Cons**：纯文档、纯注释或纯后端内部工具 PR 也必须承担 Playwright Chromium 启动与执行耗时，并放大偶发浏览器 Flaky 影响面。
*   **Reason for Rejection**：与非 UI/非契约 PR 的反馈效率冲突；将纯前端 Mock 测试迁入 `ci.yml` 前端作业、在 `docker.yml` 单一必过作业内按完整路径集条件执行 `main_flow_browser.mjs` 兼顾拦截面与无关 PR 速度。

### Alternative C2：PR 仅跑容器轻量探活，全部浏览器 E2E 放周期任务与手动标签

*   **Pros**：PR 阶段零浏览器 Flaky 风险且无需在 PR 中缓存 Chromium。
*   **Cons**：前端页面渲染失效、按钮交互断裂、支付弹窗状态错乱等页面级缺陷无法在前端 PR 合入前自动拦截。
*   **Reason for Rejection**：依赖人工记忆贴标签触发易漏检，涉及前端与契约的 PR 应在合入前自动经过真实浏览器回归。

### Alternative D1：Semgrep OSS + Trivy

*   **Pros**：基于源码 AST 匹配，不依赖 JDK 25 字节码编译，PR 扫描速度快。
*   **Cons**：Semgrep OSS 缺乏跨文件深层污点数据流分析，对跨 Controller -> Service -> Mapper 的深层注入路径检出深度弱于 CodeQL。
*   **Reason for Rejection**：本项目为 GitHub 公开仓库，采用 PR 跑轻量 `trivy fs` + 主干/周期跑 CodeQL 兼顾 PR 速度与跨文件污点分析深度，并通过 `SPK-T1` 实测 JDK 25 编译兼容性。

### Alternative D2：CodeQL + `npm audit` / OWASP Dependency-Check

*   **Pros**：依赖扫描直接附着在 Maven 与 npm 原生工具链上。
*   **Cons**：`dependency-check-maven` 强依赖 NVD API 密钥、同步慢且误报高，`npm audit` 缺少原生带到期日的 CVE 豁免机制，且完全漏掉 Docker 基础镜像 OS 漏洞、Dockerfile 配置与硬编码密文扫描。
*   **Reason for Rejection**：维护两套生态 SCA 且缺失容器镜像与密文覆盖，综合收益低于 Trivy 一体化方案。

### Alternative E1：在 PR 阶段接入三模型测试工程同步强阻断门禁（`pull_request_target`）

*   **Pros**：试图在 PR 合入前经三模型多数决自动阻断弱断言或仅测 Mock 的测试代码。
*   **Cons**：与 L1 空断言 AST 规则（`CommentGuardrailsTest`、`comment-guard/test-guard`）及 Phase 4 Tier-1 变异门禁能力高度重叠；安全落地须额外部署 7 组复杂组件（改造硬编码 `/comment-gate-override` 的 `verify-label-actor.mjs`、为测试夹具建 PI 预检隔离防安全/门禁自测自锁、100% diff 预检与超截断 Fail-Closed、补 `issue_comment` 重跑触发器、维护 40+ 合成红队/黄金评估夹具、单人维护者应急路径及跨 Workflow 拉取热点），且在 TDD 规程下几乎每个业务 PR 都与 `comment-quality-gate.yml` 并发争抢同一组 `LLM_GATE_KEY_1/2/3`，放大 429 限流与 Fail-Closed 锁死风险。
*   **Reason for Rejection**：在既有 `COMMENT_GATE_MODE` 与 `MUTATION_GATE_MODE` 均未切出 `advisory` 的背景下，为单人维护仓建设第二套 `pull_request_target` LLM 阻断门禁的维护与误报成本显著高于收益；PR 实时防线由确定性 AST 与变异门禁承担，多模型语义审计收敛为离线 CLI + 人工确认更稳健。

### Alternative E2：PR 改动测试时自动触发非阻断评论型三模型审计

*   **Pros**：不因外部 LLM 抖动或误报阻塞 PR 合入，同时在 PR 评论区提供第二意见。
*   **Cons**：仍需维护独立的 `pull_request_target` 双目录隔离工作流与评论幂等更新逻辑，并持续在每次业务 PR 上产生三路 Token 消耗与密钥并发限流压力。
*   **Reason for Rejection**：常规 PR 语义初审已有 `.github/workflows/pr-agent.yml` 承担，深度多模型测试工程审查在迭代节点或定期重构时离线按需运行即可，无需挂接每次 PR 推送。

### Alternative F：引入 Vitest + `@vue/test-utils` + jsdom 替换 `node --test`

*   **Pros**：可在单测中直接挂载 `.vue` SFC 组件，且 Stryker 具备 Vitest 原生 `perTest` 覆盖率分析插件。
*   **Cons**：引入打包器与虚拟 DOM 测试依赖链，背离本仓库通过 `erasableSyntaxOnly` + 纯 `.ts` 状态下沉实现零打包、原生 Node 22 直接测试的既定架构，并需重写既有 18 个测试文件与 `test:coverage` 门禁。
*   **Reason for Rejection**：坚持 Node 22 原生 `node --test` 底座，直接修改 `http.ts` 相对 `.ts` 导入并收缩 Stryker 至 Tier-1 白名单即可同时满足可测性与耗时预算。

### Alternative G：后端引入 `net.jqwik:jqwik` 引擎执行属性测试

*   **Pros**：具备开箱即用的复杂生成器与自动反例最小化收缩（Shrinking）。
*   **Cons**：经实测日志核查，Spring Boot `4.1.3` 绑定 **JUnit Platform `6.0.3`**，最新 `jqwik 1.10.2` 面向 JUnit Platform 1.x 开箱不兼容（且含 Anti-AI stdout 提示）；同时会引入 `CommentGuardrailsTest` `@Property` 漏检、ErrorProne `-Xep:UnusedMethod:ERROR` 拦截 `private` 属性方法、`.jqwik-database` 污染工作区以及 PIT 变异下 Shrinking 耗时爆炸；而后端 4 个目标模块本身输入空间有限。
*   **Reason for Rejection**：采用 JUnit 6 原生 `@ParameterizedTest` + `PBT_SEED` 确定性生成器零依赖兼容 PIT 与现有全部 AST/ErrorProne 门禁，性价比显著更高。

---

## Risks & Limits

*   **`SPK-T1` CodeQL 与 JDK 25 / ErrorProne 不兼容风险**：若 GitHub Hosted Runner 最新 CodeQL Extractor 暂不支持 JDK 25 classfile 69 或与 ErrorProne 冲突，先经 `<profile id="codeql">`（`combine.self="override"`）验证剥离 ErrorProne；若 Extractor 本身尚不支持 JDK 25，则先上线 `javascript-typescript` CodeQL 与全栈 Trivy，Java SAST 暂以 ErrorProne + FindSecBugs/后续 CodeQL 升级追踪 Issue 过渡，不阻断其他阶段合入。
*   **`SPK-T2` 与 CI Playwright 偶发 Flaky 边界**：Linux 无头 Chromium 在共享 Runner 高负载下可能出现单次等待超时；通过统一 `playwright-launch.mjs` 失败自动归档 Trace ZIP 与截图、`main_flow_browser.mjs` 构造独立远期排班防数据碰撞、以及工作流级明确重跑边界控制影响面；若某类页面用例出现持续性非确定性失败，允许临时隔离并登记追踪 Issue。
*   **Stryker 变异耗时上限与单模块波动**：收紧至 11 个 Tier-1 文件后单文件通常在数十秒内完成，但若单个 PR 同时修改多个大型 Tier-1 文件（如 `scheduleFormRules.ts` `227` 变异体 + `http.ts` `203` 变异体），耗时可能接近 3–5 分钟；通过小 PR 拆分、PBT 在 `STRYKER_MUTATOR_RUNNER` 下关闭收缩并收紧至 `30` runs 控制耗时不触碰 `20 min` 上限。
*   **Trivy 存量密文/配置误报与基础镜像 CVE 滞后**：仓库含不可修改的 `JwtUtils` 历史弱密钥黑名单与非生产测试口令，须由 `.trivy.yaml` 精确路径排除防首日全红；若上游基础镜像出现短期无补丁 `CRITICAL` CVE，因默认配置 `ignore-unfixed: true` 不会误阻断，有补丁但短期无法升级的传递依赖则通过受 `CODEOWNERS` 保护的 `.trivyignore.yaml`（带 `<= 90` 天 `expired_at`）受控过渡。
*   **单人维护者在门禁防篡改规则下的应急操作上限**：`.guardrails/human-maintainers.json` 当前仅含维护者 `chake111` 一人，且 `verify-label-actor.mjs` 禁止 PR 作者自签 Override。常规迭代由 `yuzhua-ai-bot` 提 PR、`chake111` 审批；极端应急场景须先在仓库 Variables 中将对应 `*_GATE_MODE` 切回 `advisory`，不可绕过分支保护规则。
*   **离线多模型测试审计的发现滞后与模型漂移约束**：收敛为按需离线 CLI 而非 PR 同步阻断后，Tier-2 集成层或非变异范围内的冗余/低价值测试需待阶段审阅或定期重构节点暴露；应对方式是以 PR 阶段的 L1 空断言 AST 规则、diff 行覆盖 `>= 80%` 与 Tier-1 双条件变异棘轮承接实时质量防线，离线审计专注跨文件冗余与结构性重构建议，且全部删改须经人工核验后执行。

---

## Non-Functional Requirements

### Security & Privacy

*   **离线审计凭据与只读安全边界**：`tools/audit-tests-llm.mjs` 仅在受信任本地终端读取环境变量 `LLM_GATE_KEY_1/2/3`，不引入新的 `pull_request_target` 密钥暴露面；报告落盘前经 `sanitizeOutputText` 与 `sanitizeErrorText` 做 `@` 提及和错误堆栈脱敏，且仅输出到 `output/test-audit/`，不修改仓库源码或测试文件。
*   **最小权限原则**：`security.yml` 与 `scheduled-quality.yml` 仅对实际上传 SARIF 的作业授予 `security-events: write`，并按同仓判断在 fork PR 跳过 `upload-sarif`；`docker.yml` 移除重复 `trivy image` 后维持只读 `contents: read`。
*   **门禁与配置防篡改**：新增 `.guardrails/mutation-policy.json`、`.guardrails/mutation-baseline.json`、`.trivy.yaml`、`.trivyignore.yaml`、`tools/run-incremental-mutation.mjs`、`tools/collect-test-metrics.mjs`、`frontend/stryker.config.mjs`、对应单测及新增 Workflow 与对应代码**同阶段**纳入 `.github/CODEOWNERS`；`guardrail:budget-approved` 由 `verify-label-actor.mjs` 校验人类维护者身份。
*   **凭据与证据脱敏**：CI 测试环境变量、k6 `summary-*.json`（脚本内 `strip_setup_data` 函数移除登录 token）与 Playwright Trace 上传前不包含生产密钥或真实用户凭据。

### Performance & Latency

*   **L0 本地秒级反馈预算**：后端 `mvn test -DexcludedGroups=meta` 纯 Surefire 业务单测执行目标 `<= 10s`（2026-11-27 基线 23 类实测 `6.40s`；不含 Maven/Checkstyle/首次编译约 `5–10s` 固定开销）；前端 `npm run test:fast` 目标 `<= 10s`（`typecheck` 单独按需执行）。
*   **L2 PR CI 耗时控制**：
    *   `ci.yml` 收缩 Stryker 至 11 个 Tier-1 文件，目标将常规单/双文件 PR 增量 Stryker 耗时控制在 `<= 180s`（对比 2026-11-27 涉及全部 27 个 TS 文件全链极端样本的 `1052.61s`），合并两遍重复的 `node --test` 另省约 `20–35s`；
    *   `docker.yml` 对非 UI/非契约 PR 保持原有轻量探活耗时（零新增浏览器或慢脚本等待），UI/契约 PR 经复合动作缓存恢复 Chromium 运行 `main_flow_browser.mjs --standalone`；
    *   `security.yml` PR 阶段仅跑 `trivy fs`（目标 `<= 60s`），较重的 CodeQL（通常 5–12 分钟）移至 `push: [main]` 与周级定时不阻塞 PR。
*   **L4 周期资源边界**：`scheduled-quality.yml` 拆为 3 并行采集作业 + 1 汇聚作业，单作业 `timeout-minutes: 30`、整体墙钟目标 `<= 25 min`，配置 `concurrency` 防重叠堆积且主干无新提交时跳过重型编译/变异/E2E。

### Rollout & Rollback

*   **分阶段灰度上线**：
    *   `MUTATION_GATE_MODE`：Phase 4 完成 Tier-1 白名单分层、基线初始化与至少 2 个样本 PR 实测达标后再由 `advisory` 切至 `enforce`；
    *   `security.yml`：配置 `.trivy.yaml` 排除存量测试口令与 `JwtUtils` 黑名单后上线 PR `trivy fs`；CodeQL 在 `SPK-T1` 验通后接入 `push: [main]` 与周级定时。
*   **通过仓库变量快速降级与独立阶段回滚**：
    *   若变异门禁出现意外误报或环境故障，维护者可直接在 GitHub Repository Variables 中将 `MUTATION_GATE_MODE` 切回 `advisory` 立即恢复 PR 合并，无需代码提交；
    *   若单个新增 Workflow（`security.yml`、`scheduled-quality.yml` 等）出现系统性异常，可在 Actions 面板直接禁用该 Workflow 或通过单 PR 回滚对应阶段提交，不影响既有 `ci.yml` 与业务运行代码。

---

## Additional Resources

*   仓外前序方法论参考：`Vibe Coding 实战-测试工程总结.md`（未入库，核心五维度要点已摘要于 `Overview`）
*   仓库既有设计与工程规范：[code-quality-guardrails.md](code-quality-guardrails.md)、[frontend-skeleton-and-ux-refactoring.md](frontend-skeleton-and-ux-refactoring.md)、[AGENTS.md](../../AGENTS.md)、[工程规范与门禁说明.md](../工程规范与门禁说明.md)
*   最新历史实测基线：[20261127-guardrails-final/SUMMARY.md](../test-evidence/20261127-guardrails-final/SUMMARY.md)、[20261130-skeleton-refactor/l2-summary.md](../test-evidence/20261130-skeleton-refactor/l2-summary.md)

---

## Future Improvements

*   **前端 Stryker 细粒度覆盖过滤**：待 Node 原生 `--test` 与 Stryker 生态推出免打包 `perTest` 覆盖率驱动插件后，可进一步缩短同时修改多大型 Tier-1 文件时的变异耗时，并逐步将 Tier-2 中 9 个前端工具模块补测升级入 Tier-1。
*   **CI 跨平台视觉回归**：若未来需要将 32 张 `screenshots.mjs` 迁入 Linux CI，可通过容器化固定字体镜像重新锁定 Linux 基线，或引入结构化 DOM/布局断言替代像素高度强校验。
*   **可观测跨日耗时趋势持久化**：当前阶段 `collect-test-metrics.mjs` 仅基于 `.guardrails/mutation-baseline.json` 计算变异得分 Δ，夜间/周级完整报告以 GitHub Actions Artifact 与 Step Summary 归档；若后续迭代频次上升，可将 `metrics.json` 摘要追加至独立分支（如 `metrics-history`）生成长周期慢测试与变异得分趋势图。

---

## Detailed Implementation Plan

核心架构选型已全部定案，实施前仅经 Stage 0 Spike 确认两项工具链环境参数。以下按 **Stage 0 Spike + Phase 1 ~ Phase 6** 组织为完整变更清单，每个阶段对应一个经 `yuzhua-ai-bot` 创建并由 `chake111` 审批的独立小 PR。

### Stage 0 Spike（前置兼容实测，不合入主干代码）

1.  **`SPK-T1`（CodeQL `java-kotlin` × JDK 25 + ErrorProne）**：在临时分支触发 `github/codeql-action` 实测默认 `mvn --batch-mode --no-transfer-progress compile`（不附带跳过测试编译标志，避免触发 `check-gate-integrity.mjs` 的跳过标志拦截）；仅当实测证实与 ErrorProne 注解处理器冲突时，验证在 `backend/pom.xml` 新增 `<profile id="codeql">`，并对 `<annotationProcessorPaths combine.self="override">`（仅保留 `lombok`）与 `<compilerArgs combine.self="override">`（仅保留 `-proc:full`）使用 `combine.self="override"` 后的 SARIF 产出。
2.  **`SPK-T2`（Linux `ubuntu-latest` 无头 Chromium × 复合缓存动作）**：实测锁定版本的 Playwright Chromium 与 `.github/actions/setup-playwright/action.yml` 在 CI 中稳定跑通 `payment-ticket.browser.mjs`（本地静态服务）与 `main_flow_browser.mjs --standalone`（Compose `127.0.0.1:8088`）的耗时与稳定性。

---

### Target Files to Create/Modify

#### Phase 1：防误部署止血、4 项漂移收口、前端测试统一、`http.ts` 直测与 L0 秒级拆分

##### 1. `.github/workflows/deploy.yml` (Modify)
*   **Type / Scope**: 生产自动部署工作流（`CODEOWNERS` 保护）
*   **Rationale & Proposed Changes**: 前置止血，在 `on.push.paths-ignore` 中补充 `backend/src/test/**`、`frontend/tests/**`、`frontend/stryker.config.mjs`、`.guardrails/**`、`.github/**`、`.trivy.yaml`、`.trivyignore.yaml`，防止后续纯测试与护栏 PR 触发线上生产镜像重建与 SSH 滚动重部署。

##### 2. `tools/demo-video/build.mjs`, `tools/demo-video/compose/render-plan.mjs`, `tools/demo-video/record.mjs`, `tools/demo-video/storyboard.json` (Modify)
*   **Type / Scope**: 本地演示视频工具链（同步更新 `compose/render-cover.mjs` 等相关注释）
*   **Rationale & Proposed Changes**: 一次性修复自前置 TS 迁移提交 `5ea80f0` 遗留的全部 `brand.js` 强依赖链：将 `build.mjs:19` 与 `compose/render-plan.mjs:11` 的导入路径更新为 `frontend/src/brand.ts`；将 `record.mjs:29,100,158-160,1554` 及 `storyboard.json:5` 的 `brandSource` 校验与配置统一更新为 `frontend/src/brand.ts`，并验证 `node tools/demo-video/build.mjs --dry-run` 通过。

##### 3. `frontend/src/api/http.ts` (Modify)
*   **Type / Scope**: 前端 HTTP 传输封装模块（首屏关键路径，不新增源文件）
*   **Rationale & Proposed Changes**: 经核查 `toast.ts:28` 已有无 DOM 保护、`token.ts` 无加载期副作用且 `tsconfig.app.json:15` 已开启 `allowImportingTsExtensions`。仅将顶部 L1–L3、L13 导入改为相对 `.ts` 路径（`../utils/toast.ts`、`../utils/token.ts`、`./httpError.ts`、`./types.ts`），使其可被 Node 22 原生直接导入测试；对外签名、运行时行为与首屏 20 文件清单均不变，仍满足 `bundle-budget`（`<= 85.00 KB gz`）。

##### 4. `frontend/tests/http.test.mjs` (Create)
*   **Type / Scope**: 前端 HTTP 封装单元测试（`node:test`）
*   **Rationale & Proposed Changes**: 通过 stub `globalThis.fetch`、`localStorage`、`location`（配 `beforeEach`/`after` 复位），直接测试 `frontend/src/api/http.ts`：覆盖路径参数 URI 编码、数组/空值查询串序列化、`/admin` 与 `cfg.kind` 令牌作用域切换、`FormData` 主动删除大小写 `Content-Type`、`Idempotency-Key` 透传、真实 `AbortController` 超时中止与 `clearTimeout` 清理、401 清令牌并整页跳转（含 `silent: true` 仍强制重登）、200/非 200 业务错与空响应解包，直接覆盖 `http.ts` 203 个 `0%` 变异体。

##### 5. `frontend/tests/business-rules.test.mjs`, `frontend/tests/consult-governance.test.mjs`, `frontend/tests/consult-send.test.mjs`, `frontend/tests/http-error.test.mjs`, `frontend/tests/schedule-period.test.mjs` (Modify)
*   **Type / Scope**: 前端既有 5 个非 `test()` 单测文件
*   **Rationale & Proposed Changes**: 全部迁移为标准 `import { test, beforeEach, after } from 'node:test'` 包裹逐条用例（保留原全部断言逻辑），在 `consult-send.test.mjs` 补齐 `globalThis.WebSocket/location/localStorage` 恢复钩子、在 `consult-governance.test.mjs` 复位 `imageViewer`，使其全部受 `comment-guard/test-guard` 逐用例检查并输出细粒度单用例耗时。

##### 6. `frontend/tests/meta/**` (Move) & `frontend/package.json` (Modify) & `.gitignore` (Modify)
*   **Type / Scope**: 前端测试目录组织、npm 脚本（`CODEOWNERS` 保护）与忽略清单（同步更新 `.github/CODEOWNERS` 中原 `frontend/tests/{eslint-rules,comment-guard}.test.mjs` 路径及 `check-gate-integrity.mjs` 中 `GUARDRAIL_TEST_PREFIXES`）
*   **Rationale & Proposed Changes**:
    *   将 5 个耗时元测试（`api-schema-check.test.mjs`、`eslint-rules.test.mjs`、`bundle-budget.test.mjs`、`diff-coverage.test.mjs`、`comment-guard.test.mjs`）统一迁入 `frontend/tests/meta/`（更新相对路径引用或 `findRepoRoot()`）；
    *   `frontend/package.json` 新增 `test:fast`（仅跑 `tests/*.test.mjs`，实现 `<= 10s` L0 反馈）、更新 `test` / `test:coverage` 覆盖 `tests/*.test.mjs tests/meta/*.test.mjs`，新增 `test:report` 使用原生多 reporter：`--test-reporter=spec --test-reporter-destination=stdout --test-reporter=junit --test-reporter-destination=../output/test-metrics/frontend-junit.xml`；
    *   `.gitignore` 补充 `output/test-metrics/` 与 `output/playwright/`。

##### 7. `backend/src/test/java/com/yuzhua/arch/ArchitectureRulesTest.java`, `backend/src/test/java/com/yuzhua/arch/CommentGuardrailsTest.java`, `backend/src/test/java/com/yuzhua/contract/OpenApiContractTest.java` (Modify) & `.github/CODEOWNERS` (Modify)
*   **Type / Scope**: 后端三大慢元测试与代码所有者配置（`CODEOWNERS` 保护）
*   **Rationale & Proposed Changes**: 在 3 个元测试类级别添加 JUnit 6 `@Tag("meta")`，不改变任何断言与 L1 `mvn test` 默认行为，使本地 L0 可通过 `mvn test -DexcludedGroups=meta` 跳过耗时 `13–16s+` 的全仓字节码/AST/OpenAPI 扫描，仅跑业务与安全单测（基线 23 类 Surefire 测试期 `6.40s`）；同步在 `.github/CODEOWNERS` 补入 `/backend/src/test/java/com/yuzhua/contract/**`（修复此前仅保护 `arch/**` 的空缺）与移动后的 `frontend/tests/meta/**` 门禁测试路径。

##### 8. `AGENTS.md`, `docs/工程规范与门禁说明.md`, `README.md` (Modify)
*   **Type / Scope**: 仓库工程规范与文档索引
*   **Rationale & Proposed Changes**:
    *   清零剩余 3 项文档漂移：将 `AGENTS.md` 与 `README.md:129` 中误写的 `tools/style-guard/index.mjs` 修正为 `frontend/tools/style-guard/index.mjs`；将 `docs/工程规范与门禁说明.md:24` 的 R3 模型名修正为 `mimo-v2.6-flash`、L95 过时的「首屏 16 文件」修正为「首屏 20 文件」；更新 `README.md:135` 补入 `20261130-skeleton-refactor` 归档链接；
    *   在 `AGENTS.md` 规矩三固化统一五级（`L0 / L1 / L2 / L3 / L4`）验证命令（同步补齐 TS diff 覆盖率、TS 增量变异与 `.github/scripts/*.test.mjs`）、AI 协作红灯先行 TDD 规程与定期测试重构触发线。

---

#### Phase 2：后端高风险安全/业务盲区与容器级 WebSocket `*IT`

##### 9. `backend/src/test/java/com/yuzhua/service/FileStorageServiceTest.java` (Create)
*   **Type / Scope**: 后端安全边界单元测试（JUnit 6 + `@TempDir`）
*   **Rationale & Proposed Changes**: 覆盖 5 种合法图片魔数（`jpg/jpeg/png/gif/webp`）落盘与返回 URL 格式（`^<urlPrefix>/\d{4}/\d{2}/\d{2}/[0-9a-f]{32}\.<ext>$`）；覆盖含合法白名单后缀与匹配魔数的 `../../a.png`、`C:\evil\a.png`、`a..b.PNG` 经 `extractSafeExt` 剥离目录前缀后**安全落盘**且实际路径经 `normalize()` 严格 `startsWith(base)`（零目录逃逸）；覆盖空文件、超限文件、`null`/无扩展名/非法扩展名（`.svg`/`.html`/空字节尾缀）、伪造扩展名（文本伪装 `.png`/截断 WebP 头）拒收抛 `BizException`，以及写入 `IOException` 映射 500。

##### 10. `backend/src/test/java/com/yuzhua/security/WsHandshakeInterceptorTest.java` (Create)
*   **Type / Scope**: 后端 WebSocket 握手鉴权单元测试
*   **Rationale & Proposed Changes**: 覆盖 `?token=` 优先提取、`Authorization: Bearer ...` 回退、缺失/无效 token 返回 `401` 与 `false`、管理员角色返回 `403`、`AccountGuard.active == false` 返回 `401`、宠主与医生握手通过后 `ATTR_USER` 与合法/非法 `sessionId`（非数字、空白）属性注入边界。（注：`WsHandshakeInterceptor.asLong` 对超长溢出纯数字未捕获 `NumberFormatException` 属存量生产缺陷，按 `Non-Goals` 先独立提交生产修复 PR 捕获异常并限定 ASCII 数字后再补溢出忽略断言，或暂记追踪 Issue）。

##### 11. `backend/src/test/java/com/yuzhua/websocket/ConsultDeliveryGuardTest.java` (Create)
*   **Type / Scope**: 后端出站帧投递守卫单元测试
*   **Rationale & Proposed Changes**: 覆盖 `checkBusiness`（账号失效 -> `ACCOUNT_INVALID`、会话不存在/非当事人/已被处置 -> `SESSION_DENIED`、`sessionId == null` 或正常 `CLOSED` 会话 -> `OK`）、`checkParticipant`（已处置会话仍放行原参与方处置通知、非参与方拒绝）与 `checkAccount` 三类方法全分支。

##### 12. `backend/src/test/java/com/yuzhua/service/AdminUserServiceTest.java` (Create)
*   **Type / Scope**: 后端管理员认证服务单元测试
*   **Rationale & Proposed Changes**: 沿用 `AppointmentServiceTest` 模式预先调用 `TableInfoHelper.initTableInfo(...)`、经 `ReflectionTestUtils.setField` 注入 `baseMapper` 并在 `@AfterEach` 清理 `UserContext`；覆盖 `login`（空参数、账号不存在与密码错统一反枚举、停用拦截、成功刷新 `lastLoginTime` 并签发含 `doctorId`/`ver` 令牌）、`current()`（有效返回与账号被删 401）以及高风险 `@Transactional` 方法 `changePassword`（原密码错误拒绝、成功加密写库并递增 `token_version` 踢旧令牌）。

##### 13. `backend/src/test/java/com/yuzhua/service/StatsServiceTest.java` (Create)
*   **Type / Scope**: 后端看板统计服务单元测试
*   **Rationale & Proposed Changes**: 沿用 `TableInfoHelper.initTableInfo(...)`、`ReflectionTestUtils.setField` 与 `@AfterEach UserContext.clear()` 约束；覆盖 `dashboard` 的角色隔离（医生强制按本人 `doctorId` 收窄、管理员即便绑定 `doctorId` 也传 `null` 看全院）、`days` 窗口裁剪（`null -> 14`、`<= 0 -> 1`、`> 90 -> 90`）与空聚合结果 `null -> 0 / BigDecimal.ZERO` 兜底。

##### 14. `backend/src/test/java/com/yuzhua/it/ConsultWebSocketIT.java` (Create)
*   **Type / Scope**: 后端容器级 WebSocket 集成测试（Failsafe `*IT`，继承 `MySqlITSupport`）
*   **Rationale & Proposed Changes**: 在测试夹具中显式插入绑定 `doctor_id = 9001L` 的 `DOCTOR` 角色 `admin_user` 账号并创建已接诊问诊会话（补齐 `MySqlITSupport.seedFixtures()` 缺口）；注入 `@LocalServerPort` 使用 `StandardWebSocketClient` 直连 `ws://127.0.0.1:<port>/api/ws/consult`，基于 Testcontainers MySQL 验证：① 无 token 401 拒连与管理员 token 403 拒连；② 宠主与医生正常建连并收到 `READY`/`HISTORY` 帧；③ 宠主发消息收到对应 `requestId` 的 `ACK` 且医生实时收到 **`MSG`**（`MsgFrame`）推送；④ 拆测两类守卫行为：账号被停用后 WebSocket 被服务端以 `CloseStatus.POLICY_VIOLATION (1008)` 关闭，会话被管理员处置后先下发 `MODERATION` 帧并清退房间订阅、后续业务推送被 `ConsultDeliveryGuard` 丢弃且连接保持开放。

---

#### Phase 3：定向属性测试（PBT）与蜕变测试（MT）

##### 15. `backend/src/test/java/com/yuzhua/support/PbtSupport.java` (Create)
*   **Type / Scope**: 后端零依赖确定性属性测试生成器（基于 JUnit 6 原生 `@ParameterizedTest`）
*   **Rationale & Proposed Changes**: 统一读取环境变量 `PBT_SEED`（缺省固定默认种子，失败消息打印可复现种子），检测 `MUTATION_MODE=1` 时自动收紧每项属性试验次数（如常规 `100` 次、变异模式 `30` 次），为 `@MethodSource` 提供确定性 `SplittableRandom` 流，零新增 JUnit 引擎依赖，原生兼容 JUnit Platform `6.0.3`、PIT、ErrorProne `-Xep:UnusedMethod:ERROR` 与 `CommentGuardrailsTest`。

##### 16. `backend/src/test/java/com/yuzhua/service/DoctorSchedulePropertyTest.java`, `backend/src/test/java/com/yuzhua/service/AppointmentStatePropertyTest.java`, `backend/src/test/java/com/yuzhua/service/FileStoragePropertyTest.java`, `backend/src/test/java/com/yuzhua/service/StatsWindowPropertyTest.java` (Create)
*   **Type / Scope**: 后端属性与蜕变测试套件（JUnit 6 `@ParameterizedTest` + `PbtSupport`）
*   **Rationale & Proposed Changes**: 针对四大规则模块校验随机不变量与蜕变关系（每个随机 trial 内用 `try/finally { UserContext.clear(); }` 隔离并静态初始化 `TableInfoHelper`）：排班容量守恒（`total >= booked`、`remain == total - booked`、90 天批量上限与扩容单调蜕变）、预约状态迁移合法闭包与终态不可逆、随机路径片段/非白名单后缀/非法魔数下的安全落盘或拒收防逃逸、以及统计天数窗口裁剪 `[1, 90]` 单调不减。

##### 17. `frontend/package.json`, `frontend/package-lock.json` (Modify) & `.github/CODEOWNERS` (Modify)
*   **Type / Scope**: 前端开发依赖与锁定文件（同步将 `/frontend/package-lock.json` 纳入 `.github/CODEOWNERS`）
*   **Rationale & Proposed Changes**: 在 `devDependencies` 添加 `fast-check`（纯测试依赖，经生产产物检索确认零进入 `frontend/dist/assets/`）；同步锁文件。

##### 18. `frontend/tests/helpers/pbt.mjs` (Create), `frontend/tests/style-guard.test.mjs` (Modify), `frontend/tests/allergy.property.test.mjs`, `frontend/tests/loading-phase.property.test.mjs`, `frontend/tests/schedule-rules.property.test.mjs` (Create)
*   **Type / Scope**: 前端属性与蜕变测试套件（`node:test` + `fast-check`）
*   **Rationale & Proposed Changes**:
    *   `helpers/pbt.mjs` 统一封装 `pbtOptions()`：读取 `process.env.PBT_SEED`（缺省固定默认种子），检测 `process.env.STRYKER_MUTATOR_RUNNER` 存在时返回 `{ seed, numRuns: 30, endOnFailure: true }` 防止变异测试下 Shrinking 耗时爆炸与棘轮抖动；
    *   在 `frontend/tests/style-guard.test.mjs:262-273` 既有逐像素循环中补 3 行宽度单调性与边界断言（`[320, 2400]` 显列单调且 `450 <= visibleWidth(w) <= TABLE_BUDGET`〔来自 `frontend/tools/style-guard/index.mjs:36`〕、`[450, 2400]` 上 `visibleWidth(w) <= w`、`[320, 449]` 恒 `450px`）；
    *   新建 3 个纯规则模块属性测试：`allergy.property.test.mjs`（噪声标点生成器严格限定于 `allergy.ts:2` 的 `EDGE_PUNCTUATION` 及其全角 NFKC 等价字符集，验归一化不变性与防漏报单调性）、`loading-phase.property.test.mjs`（乱序完成丢弃过期响应与刷新失败保底数据）、`schedule-rules.property.test.mjs`（时段与支付截止边界偏序守恒）。

---

#### Phase 4：白名单 Tier-1 双条件变异棘轮与轻量测试可观测聚合

##### 19. `.guardrails/mutation-policy.json` (Create)
*   **Type / Scope**: 跨端模块分层变异策略单一事实源（`CODEOWNERS` 保护）
*   **Rationale & Proposed Changes**: 按固定 JSON Schema 定义 Java 与 TS 的 `tier1`、`tier2`、`tier3` 显式路径清单、精确路径优先于目录排除规则（放行 `config/SlowSqlInterceptor.java`）以及默认底线（`tier1Floor: 70`）：
    ```json
    {
      "schemaVersion": 1,
      "tier1Floor": 70,
      "java": {
        "tier1": ["backend/src/main/java/com/yuzhua/security/**", "backend/src/main/java/com/yuzhua/websocket/**", "backend/src/main/java/com/yuzhua/task/**", "backend/src/main/java/com/yuzhua/common/**", "backend/src/main/java/com/yuzhua/config/SlowSqlInterceptor.java", "backend/src/main/java/com/yuzhua/service/FileStorageService.java", "backend/src/main/java/com/yuzhua/service/StatsService.java", "backend/src/main/java/com/yuzhua/service/AdminUserService.java"],
        "tier2": ["backend/src/main/java/com/yuzhua/controller/**", "backend/src/main/java/com/yuzhua/service/**"],
        "tier3": ["backend/src/main/java/com/yuzhua/vo/**", "backend/src/main/java/com/yuzhua/dto/**", "backend/src/main/java/com/yuzhua/entity/**", "backend/src/main/java/com/yuzhua/props/**", "backend/src/main/java/com/yuzhua/domain/enums/**", "**/package-info.java"]
      },
      "ts": {
        "tier1": ["frontend/src/utils/allergy.ts", "frontend/src/utils/demoPreset.ts", "frontend/src/api/http.ts", "frontend/src/api/httpError.ts", "frontend/src/utils/idempotencyKey.ts", "frontend/src/utils/loadingPhase.ts", "frontend/src/utils/noticeDraftRules.ts", "frontend/src/utils/paymentDeadline.ts", "frontend/src/utils/routeProgress.ts", "frontend/src/utils/scheduleFormRules.ts", "frontend/src/utils/tableDensity.ts"],
        "tier2": ["frontend/src/stores/*.ts", "frontend/src/utils/*.ts"],
        "tier3": ["frontend/src/api/admin.ts", "frontend/src/api/user.ts", "frontend/src/api/common.ts", "frontend/src/api/schema.d.ts", "frontend/src/api/types.ts", "**/*.d.ts"]
      }
    }
    ```

##### 20. `.guardrails/mutation-baseline.json` (Create)
*   **Type / Scope**: Tier-1 分模块双条件不退化棘轮基线（`CODEOWNERS` 保护）
*   **Rationale & Proposed Changes**: 基于 Phase 1–3 完成后的全量实测初始化，采用固定 Schema 记录每个 Tier-1 模块相对路径的基线（含 `baselineSurvived` 支持双条件判定）：
    ```json
    {
      "schemaVersion": 1,
      "updatedAt": "2026-12-xx",
      "evidenceCommit": "<sha>",
      "modules": {
        "frontend/src/utils/noticeDraftRules.ts": { "tier": 1, "floor": 70, "baseline": 85.71, "baselineSurvived": 3 }
      }
    }
    ```
    基线随里程碑 PR 人工抬升；下调 `baseline`/`floor`、增加 `baselineSurvived`、删除模块键或降层均须 `CODEOWNERS` + 人类维护者 `guardrail:budget-approved` 审批。

##### 21. `frontend/stryker.config.mjs` (Modify)
*   **Type / Scope**: 前端 Stryker 配置（同步纳入 `CODEOWNERS` 保护）
*   **Rationale & Proposed Changes**: 将默认 `mutate` 范围收紧至 `.guardrails/mutation-policy.json` 的 11 个 Tier-1 文件（剔除 `1,720` 个 Tier-2/Tier-3 变异体）；`commandRunner.command` 改为调用 `node --test tests/*.test.mjs`（自动涵盖 `http.test.mjs` 与 3 个 `*.property.test.mjs` 且自动排除 `tests/meta/`）；将 `thresholds.break` 设为 `null`（消除 `@stryker-mutator/core@10.1.1` 无 `--thresholds.break` CLI 参数导致 L4 Tier-2 观测崩溃的问题）。

##### 22. `tools/run-incremental-mutation.mjs` (Modify) & `frontend/tests/mutation-policy.test.mjs` (Create)
*   **Type / Scope**: 跨端变异测试驱动脚本及其单测（同步纳入 `CODEOWNERS` 与 `GUARDRAIL_TEST_PREFIXES`）
*   **Rationale & Proposed Changes**:
    *   新增参数 `--scope pr|nightly`、`--policy <path>`、`--baseline <path>`、`--report-out <path>`；移除硬编码 `JAVA_EXCLUDED_RE` 与传给 PIT 的全局 `-DmutationThreshold`，由脚本统一执行逐模块判定；
    *   PR 模式仅对改动到的 Tier-1 模块运行 PIT（注：`MUTATION_MODE=1` 注入 `PbtSupport`）或 Stryker，按 `Math.floor(killed * 10000 / total) / 100` 向下截断计算得分（`KILLED` 与 `TIMED_OUT` 均计击杀；PIT `mutations.xml` 按 `<mutatedClass>` 剥离 `$...` 聚合到主类），校验 `scorePct >= floor && (scorePct >= baseline || survived <= baselineSurvived)`；
    *   `--scope nightly` 模式在前端通过 Stryker CLI `--mutate` 显式传入 Tier-1 + Tier-2 文件列表、后端传入 Tier-1 + Tier-2 类模式，仅对 Tier-1 执行棘轮判红，Tier-2 仅输出分模块与存活变异行号明细 JSON；
    *   单测 `frontend/tests/mutation-policy.test.mjs` 沿用 `frontend/tests/meta/diff-coverage.test.mjs` 的 `findRepoRoot()` + `pathToFileURL` 模式，覆盖分级优先级、双条件棘轮放行/阻断边界、向下截断防舍入自失败、主类 `$...` 聚合与零变更短路。

##### 23. `tools/collect-test-metrics.mjs` (Create) & `frontend/tests/collect-test-metrics.test.mjs` (Create)
*   **Type / Scope**: 跨端测试可观测性聚合脚本及其单测（同步纳入 `CODEOWNERS` 与 `GUARDRAIL_TEST_PREFIXES`）
*   **Rationale & Proposed Changes**:
    *   直接复用 `tools/check-diff-coverage.mjs:70-150`（`parseJacocoXml`/`parseLcov`）与 `tools/run-incremental-mutation.mjs:38-68`（PIT/Stryker 解析）+ 新增轻量共享 JUnit XML 解析函数读取后端 Surefire/Failsafe `TEST-*.xml` 与前端 `frontend-junit.xml`；
    *   明确 CLI 参数：`--lang java|ts|all`、`--out-dir output/test-metrics`、`--summary-out <path>`、`--slow-unit-ms 2000`、`--slow-it-ms 15000`、`--policy .guardrails/mutation-policy.json`、`--baseline .guardrails/mutation-baseline.json`；
    *   输出 `metrics.json`（含 `generatedAt`、`lang`、`suites[]`、`slowTestsTop10[]`、`modules[]`〔`path`/`tier`/`lineCoveragePct`/`mutationScorePct`/`baselinePct`/`deltaPct`/`survivedLines[]`〕、`zeroCoverageTier1[]`）与 `metrics.md`；单测使用 `findRepoRoot()` + 合成 XML/JSON 夹具校验解析、单端容错与排序准确度。

##### 24. `.github/workflows/ci.yml`, `.github/scripts/check-gate-integrity.mjs`, `.github/CODEOWNERS` (Modify)
*   **Type / Scope**: 主 PR CI 流水线、防绕过门禁脚本与代码所有者保护清单（`CODEOWNERS` 保护）
*   **Rationale & Proposed Changes**:
    *   `ci.yml`：
        1. `backend` 作业补加 `actions/setup-node@22.x`，切换 `run-incremental-mutation.mjs` 为 `--lang java --scope pr --policy ... --baseline ...`，末尾执行 `collect-test-metrics.mjs --lang java` 写入 Step Summary；
        2. `frontend` 作业合并原 L96 与 L101 重复运行的两遍 `node --test` 为单次多 reporter 执行（同时产出覆盖率校验、`coverage/lcov.info` 与 `output/test-metrics/frontend-junit.xml`）；切换 Stryker 为 `--lang ts --scope pr --policy ... --baseline ...`；新增 `npm ci --prefix .github/scripts --ignore-scripts` 后运行 `node --test .github/scripts/*.test.mjs`（补齐既有 `comment-gate.test.mjs`）；末尾执行 `collect-test-metrics.mjs --lang ts` 写入 Step Summary；
        3. 经至少 2 个样本 PR 实测校准达标后，将 GitHub Repository Variable `MUTATION_GATE_MODE` 从 `advisory` 切换至 `enforce`。
    *   `check-gate-integrity.mjs`（同步落地防绕过护栏）：① 新增 `.guardrails/mutation-baseline.json` 与 `mutation-policy.json` 防篡改检查（下调 `baseline`/`floor`、增加 `baselineSurvived`、删模块键或将 Tier-1 降层均须 `guardrail:budget-approved` 人类审批）；② 将 `-DexcludedGroups=meta` 加入**路径限定型**跳过拦截（仅校验 `.github/workflows/**`、`backend/pom.xml`、`frontend/package.json`、`tools/**`，豁免 `docs/**`、`*.md` 防误杀文档 PR）；③ 将 `frontend/tests/mutation-policy.test.mjs` 与 `frontend/tests/collect-test-metrics.test.mjs` 纳入 `GUARDRAIL_TEST_PREFIXES`。
    *   `.github/CODEOWNERS`：同步显式补全 `/tools/run-incremental-mutation.mjs`、`/tools/collect-test-metrics.mjs`、`/frontend/stryker.config.mjs`、`/frontend/tests/mutation-policy.test.mjs`、`/frontend/tests/collect-test-metrics.test.mjs`。

---

#### Phase 5：CI 浏览器 E2E 分层、CodeQL + Trivy 安全扫描、周期重型流水线与 k6 归档

##### 25. `tools/lib/playwright-launch.mjs` (Create) & `.github/actions/setup-playwright/action.yml` (Create)
*   **Type / Scope**: 跨平台浏览器启动辅助与单一 Playwright 缓存复合动作（`CODEOWNERS` 保护）
*   **Rationale & Proposed Changes**:
    *   从 `tools/skeleton_check.mjs:84-118` 下沉共享实现至 `tools/lib/playwright-launch.mjs`，明确导出 `loadPlaywright()`、`launchBrowser({ headless, channel })`（Linux 默认省略 `channel` 走原生无头 Chromium、Windows 默认 `msedge` 并支持回退）与 `withFailureTrace(context, label, fn)`（失败自动落盘 Trace ZIP 与截图至 `output/playwright/`）；
    *   复合动作 `.github/actions/setup-playwright/action.yml` 单一锁定 Playwright 版本、使用 `playwright-${{ runner.os }}-<version>` 缓存键恢复浏览器二进制并执行 `install --with-deps chromium`，消除多工作流重复配置。

##### 26. `tools/main_flow_browser.mjs`, `frontend/tests/payment-ticket.browser.mjs`, `tools/skeleton_check.mjs` (Modify)
*   **Type / Scope**: 浏览器 E2E 脚本（不再改造强依赖 `mysql` 时间回拨的 `tools/main_flow_check.mjs`）
*   **Rationale & Proposed Changes**:
    *   `tools/main_flow_browser.mjs` 新增 `--standalone --base-url <url> --api-url <url>` 模式，脱离 `tools/qa_env.py`（本地隔离测试栈启动器）与 `127.0.0.1:5197` 硬编码，通过管理端 REST 创建独立远期排班直连 Compose `127.0.0.1:8088`（保留既有 `--config` 本地模式）；
    *   `frontend/tests/payment-ticket.browser.mjs` 补充 `--base-url` 参数解析（兼容 `PAYMENT_TEST_URL` 环境变量）；
    *   3 个浏览器脚本统一改调 `tools/lib/playwright-launch.mjs` 并在失败时保存 Trace 与截图。

##### 27. `.github/workflows/ci.yml` & `.github/workflows/docker.yml` (Modify)
*   **Type / Scope**: PR 前端静态浏览器回归与容器条件 E2E 流水线（`CODEOWNERS` 保护）
*   **Rationale & Proposed Changes**:
    *   `ci.yml` `frontend` 作业：在 `npm run bundle-budget` 后调用 `.github/actions/setup-playwright`，起轻量静态服务预览 `dist/` 并运行 `node frontend/tests/payment-ticket.browser.mjs --base-url http://127.0.0.1:4173`（100% Mock `/api/**`，零 Docker 等待；失败上传 `output/playwright/` Artifact）。
    *   `docker.yml`（维持单一必过作业 `compose-build-and-smoke` 与只读 `permissions: { contents: read }`）：
        1. `actions/checkout` 增加 `fetch-depth: 0`，补充 `actions/setup-node@22.x`；
        2. 全 PR 启动 Compose 后执行既有健康/种子图/Prometheus/nginx 拦截探活；
        3. 步骤内检测 `github.event_name == 'workflow_dispatch'` 或 `git diff --name-only origin/${{ github.base_ref }}...HEAD` 命中 `frontend/**`、`deploy/**`、`compose.yaml`、`sql/**`、`contracts/**`、`backend/src/main/java/com/yuzhua/{controller,websocket,service,vo,dto}/**`；命中则调用 `setup-playwright` 运行 `node tools/main_flow_browser.mjs --standalone --base-url http://127.0.0.1:8088 --api-url http://127.0.0.1:8088/api`（失败上传 Trace/截图与容器日志 Artifact）。

##### 28. `.github/workflows/security.yml` (Create), `.trivy.yaml` (Create), `backend/pom.xml` (Conditional Modify), `.github/scripts/check-gate-integrity.mjs` & `.github/CODEOWNERS` (Modify)
*   **Type / Scope**: 自动化 SAST/SCA 安全扫描工作流、Trivy 路径排除配置与防绕过同步（`CODEOWNERS` 保护）
*   **Rationale & Proposed Changes**:
    *   `security.yml` 声明最小权限 `permissions: { contents: read, security-events: write, actions: read }`：
        1. `trivy-fs` 作业（`pull_request` + `push: [main]` + 每周日 `02:30 UTC` + `workflow_dispatch`）：执行 `trivy fs`（`scanners: vuln,misconfig,secret`，读取 `.trivy.yaml`），`ignore-unfixed: true`，仅 `CRITICAL` 有补丁漏洞与非白名单 `secret` 返回非零退出阻断，`HIGH` 与 `misconfig` 输出 SARIF（同仓 PR/push 经 `if: always()` 上传 SARIF，fork PR 跳过上传仅保留退出码阻断）；
        2. `codeql` 矩阵作业（`push: [main]` + 每周日 `02:30 UTC` + `workflow_dispatch`，覆盖 `java-kotlin` 与 `javascript-typescript`）：仅当 `SPK-T1` 证实默认 `mvn compile` 与 ErrorProne 冲突时，在 `backend/pom.xml` 新增 `<profile id="codeql">`（`<annotationProcessorPaths combine.self="override">` 与 `<compilerArgs combine.self="override">`），并同步在 `check-gate-integrity.mjs` 禁止除 `security.yml` 外的任何文件使用 `-Pcodeql`；
    *   `.trivy.yaml` 精确排除禁止改动的 `JwtUtils` 历史弱密钥黑名单及 `application.yml` / `MySqlITSupport.java` / `docker.yml` / `tools/load/run-load.sh` / `compose.yaml` 中非生产测试凭证，避免首日误报；
    *   `.github/CODEOWNERS` 同步显式补入 `/.trivy.yaml` 与预置 `/.trivyignore.yaml`（当前待豁免 CVE 为 0，暂不建 `.trivyignore.yaml` 文件与校验脚本）。

##### 29. `.github/workflows/scheduled-quality.yml` (Create)
*   **Type / Scope**: L4 周期定时重型质量回归流水线（`CODEOWNERS` 保护）
*   **Rationale & Proposed Changes**: 每周日 `03:00 UTC` + `workflow_dispatch`（配置 `concurrency`；定时触发首步比对 `main` 最近 7 天是否有新提交，无新提交跳过重型编译/变异/E2E 仅跑镜像扫描），采用 4-Job 拓扑（单作业 `timeout-minutes: 30`）：
    1. `backend-heavy`（`contents: read`）：全量 `mvn verify` + `run-incremental-mutation.mjs --lang java --scope nightly --policy ... --baseline ... --report-out ...`，上传 Surefire/Failsafe/JaCoCo/PIT Artifact；
    2. `frontend-heavy`（`contents: read`）：全量 `npm run verify`（产出 `frontend-junit.xml` 与 `lcov.info`）+ `run-incremental-mutation.mjs --lang ts --scope nightly --policy ... --baseline ... --report-out ...`，上传产物 Artifact；
    3. `e2e-and-image-scan`（`contents: read`, `security-events: write`）：启动 Compose 栈，运行 `main_flow_browser.mjs --standalone` 与 `skeleton_check.mjs --base-url http://127.0.0.1:8088`，并对 `yuzhua-backend:local` 与 `yuzhua-web:local` 执行 `trivy image`（`ignore-unfixed: true`，`if: always()` 上传 SARIF）；
    4. `report-and-verdict`（`needs: [backend-heavy, frontend-heavy, e2e-and-image-scan]`, `if: always()`）：下载全部 Artifact 运行 `collect-test-metrics.mjs --lang all`，产出并上传 `metrics.json`/`metrics.md` 写入 Step Summary；若任一上游 Tier-1 棘轮、E2E 或 `CRITICAL` 镜像扫描失败则判红并通过 Actions 失败告警通知维护者。

##### 30. `docs/test-evidence/<YYYYMMDD>-load-baseline/` (Create) & `README.md` (Modify)
*   **Type / Scope**: k6 并发与稳态压测实测证据归档及主文档实测链接同步
*   **Rationale & Proposed Changes**: 在隔离栈显式指定 `EVIDENCE_DIR=docs/test-evidence/<YYYYMMDD>-load-baseline KEEP=0` 依次执行 `tools/load/run-load.sh` 与 `tools/load/run-steady.sh`（区分日志文件名避免覆盖 `fixture.log`），核验 `tools/load/verify.sql`（压测后号源守恒 SQL 校验脚本）全通过且 `strip_setup_data` 已脱敏登录令牌，归档 `summary-race.json`、`summary-oversell.json`、`summary-steady.json` 并同步回写 `README.md:135`。

---

#### Phase 6：共享 LLM 客户端抽离与离线多模型测试工程审计 CLI

##### 31. `.github/scripts/lib/llm-client.mjs` (Create) & `.github/scripts/comment-review-gate.mjs` (Modify)
*   **Type / Scope**: 零第三方依赖共享三异构 LLM 传输模块与注释门禁委托改造（`CODEOWNERS` 保护）
*   **Rationale & Proposed Changes**: 从 `comment-review-gate.mjs` 抽离不依赖 `ajv` 的纯 Node 22 传输与消毒函数（`fetchWithRetry`、`detectApiFormat`、`stripJsonFences`、`mergeExtraBody`、`runWithConcurrency`、`sanitizeOutputText`、`sanitizeErrorText`，以及将 `schemaName` 与 `schema` 参数化的 `callModelEndpoint`），由 `comment-review-gate.mjs` 直接导入委托调用，经既有 `.github/scripts/comment-gate.test.mjs` 确认零行为回归，避免跨脚本复制模板代码冲击 `jscpd <= 3%`。

##### 32. `tools/audit-tests-rubric.md` (Create), `tools/audit-tests-llm.mjs` (Create) & `frontend/tests/audit-tests-llm.test.mjs` (Create)
*   **Type / Scope**: 离线多模型测试工程交叉审计 Rubric、CLI 脚本及其单测
*   **Rationale & Proposed Changes**:
    *   `tools/audit-tests-rubric.md`：定义独立于原实现对话历史的 5 项审查维度（`WEAK_OR_EMPTY_ASSERTION`、`TAUTOLOGY_MOCK_ONLY`、`DUPLICATE_COVERAGE`、`MISSING_BOUNDARY_INVARIANT`、`FLAKY_OR_SLOW_PATTERN`）、标准处置枚举（`KEEP / MODIFY / REWRITE / MERGE / DELETE`）以及交互测试豁免条款（校验入站/出站协议载荷与状态迁移的交互单测不判无效 Mock 测试）；
    *   `tools/audit-tests-llm.mjs`：支持 `--files <paths...>` / `--diff <base>`、`--metrics output/test-metrics/metrics.json`（注入慢测试与存活变异热点）、`--out-dir output/test-audit` 与 `--dry-run`；复用 `tools/comment-audit-baseline.mjs:170` 导出的 `scanCodeLexical` 抽取目标测试函数切片并附加被测类/函数公开签名；通过 `.github/scripts/lib/llm-client.mjs` 读取 `.guardrails/llm-gate-config.json` 与环境变量 `LLM_GATE_KEY_1/2/3` 并发独立调用 R1/R2/R3；对三方 JSON 输出执行确定性结构校验与 `(file, line_overlap ±3)` 聚类汇总（标注 `1/3` / `2/3` / `3/3` 共识票数与建议处置），脱敏后输出 `output/test-audit/audit-report.json` 与 `audit-report.md` 供人类维护者审阅决定，不修改仓库任何源码或测试文件；
    *   `frontend/tests/audit-tests-llm.test.mjs`：沿用 `findRepoRoot()` + `pathToFileURL` 模式，以桩 `fetchImpl` 覆盖三路并发调用、非法响应降级、`(file, line_overlap ±3)` 聚类计数、文本脱敏与 `--dry-run`。

##### 33. `.gitignore` (Modify) & `docs/工程规范与门禁说明.md` (Modify)
*   **Type / Scope**: 本地审计产物忽略规则与使用规范文档
*   **Rationale & Proposed Changes**: 将 `output/test-audit/` 加入 `.gitignore`；在 `docs/工程规范与门禁说明.md` 补充 `tools/audit-tests-llm.mjs` 的按需/迭代后运行命令与人工确认重构流程（不新增 `pull_request_target` 工作流，无需改动 `verify-label-actor.mjs` 与 `check-gate-integrity.mjs`）。

---

### Verification Plan

每个阶段 PR 合入前严格按五级验证体系（`L0–L4`）收口，所有实测日志归档至新日期 `docs/test-evidence/<YYYYMMDD>-test-eng-phaseN/`：

*   **按阶段最小验收映射**：
    *   **Phase 1**：`deploy.yml` 路径过滤检查 + `node tools/demo-video/build.mjs --dry-run` + `L0`/`L1` 前后端全通过（含 `http.test.mjs` 与 5 个迁移单测）+ `bundle-budget` 仍 `<= 85.00 KB gz`。
    *   **Phase 2**：后端 `mvn verify`（含 5 个新增安全/服务单测 + `ConsultWebSocketIT`）+ Java diff 行覆盖 `>= 80%`。
    *   **Phase 3**：`L0`/`L1` 含前后端属性与蜕变测试全通过（使用 `PBT_SEED` 复现验证）+ 检索 `frontend/dist/assets/` 与 `frontend/src/**` 确认 `fast-check` 零打入生产包。
    *   **Phase 4**：`run-incremental-mutation.mjs`（`--scope pr` 与 `--scope nightly`）+ `mutation-policy.test.mjs` + `collect-test-metrics.test.mjs` + `.github/scripts/*.test.mjs`（前置 `npm ci --prefix .github/scripts --ignore-scripts`）+ 至少 2 个样本 PR 实测达标后切 `MUTATION_GATE_MODE=enforce`。
    *   **Phase 5**：`ci.yml` 静态服务跑通 `payment-ticket.browser.mjs`、`docker.yml` 条件触发 `main_flow_browser.mjs --standalone`（并验证非 UI PR 正确跳过）、`security.yml`（`trivy fs` + CodeQL）、`scheduled-quality.yml`（4-Job 汇聚 + `trivy image`）以及 k6 压测归档。
    *   **Phase 6**：`npm ci --prefix .github/scripts --ignore-scripts && node --test .github/scripts/comment-gate.test.mjs`（确认抽离 `.github/scripts/lib/llm-client.mjs` 零回归）+ `node --test frontend/tests/audit-tests-llm.test.mjs` + `node tools/audit-tests-llm.mjs --dry-run`（以及配置 `LLM_GATE_KEY_1/2/3` 后对抽样测试实跑产出 `output/test-audit/audit-report.md` 人工核验）。
*   **Compilation / Build & Static Analysis**：
    *   后端：`cd backend && mvn --batch-mode --no-transfer-progress test-compile`（验证 JDK 25、Checkstyle 0 违规、ErrorProne + NullAway 通过）。
    *   前端：`cd frontend && npm run api:check && npm run typecheck && npm run lint && npm run style-guard && npm run deadcode && npm run build && npm run bundle-budget`；生产包零测试依赖检查：`git grep -n "fast-check" -- "frontend/src/**"` 返回空且 `frontend/dist/assets/` 检索无 `fast-check`。
*   **L0 / L1 Unit & Property Tests**：
    *   L0 秒级：`cd backend && mvn test -DexcludedGroups=meta`（纯 Surefire 测试期目标 `<= 10s`）；`cd frontend && npm run test:fast`（目标 `<= 10s`）。
    *   L1 全量：`cd backend && mvn test`；`cd frontend && npm run test:coverage`（`frontend/tools/style-guard/index.mjs` 与 `tableDensity.ts` 保持 `>= 95%` 行/分支/函数覆盖）；`npm ci --prefix .github/scripts --ignore-scripts && node --test .github/scripts/*.test.mjs`。
*   **L2 Integration, Diff Coverage, Mutation Ratchet & Cross-Stack Guardrails**：
    *   `cd backend && mvn --batch-mode --no-transfer-progress verify`（含原有 8 个 `*IT` + 新增 `ConsultWebSocketIT`，`SlowSqlInterceptor` LINE `>= 95%`）。
    *   `node tools/check-diff-coverage.mjs --lang java --jacoco backend/target/site/jacoco/jacoco.xml --min 80` 与 `node tools/check-diff-coverage.mjs --lang ts --lcov frontend/coverage/lcov.info --min 80`。
    *   `node tools/run-incremental-mutation.mjs --lang java --scope pr --policy .guardrails/mutation-policy.json --baseline .guardrails/mutation-baseline.json --mode enforce` 与 `--lang ts`（记录常规小 PR Stryker 耗时确认 `<= 180s` 预算）。
    *   `node tools/comment-audit-baseline.mjs --strict`（`0` 违规）、`npx --yes jscpd`（`<= 3%`）、`node tools/collect-test-metrics.mjs --lang all --out-dir output/test-metrics`（产出有效 `metrics.json`/`metrics.md`）。
*   **L3 / L4 E2E, Security, Load & Offline Multi-LLM Audit**：
    *   容器与 E2E：在 `ci.yml` 实测免 Docker `payment-ticket.browser.mjs`；在 `docker.yml` 的 `compose-build-and-smoke` 实测 UI/契约 PR 条件触发 `main_flow_browser.mjs --standalone` 与非 UI PR 正确跳过；在 `scheduled-quality.yml` 的 `e2e-and-image-scan` 实测 `main_flow_browser.mjs --standalone` + `skeleton_check.mjs`。
    *   安全扫描：在 `security.yml` 实测 PR `trivy fs` 无阻断级有补丁 `CRITICAL` 与非白名单密文、主干/周级 CodeQL SARIF 上传成功；在 `scheduled-quality.yml` 实测 `trivy image` SARIF 上传与阻断逻辑。
    *   压测归档：在隔离栈执行 `EVIDENCE_DIR=docs/test-evidence/<YYYYMMDD>-load-baseline KEEP=0 bash tools/load/run-load.sh` 与 `EVIDENCE_DIR=docs/test-evidence/<YYYYMMDD>-load-baseline KEEP=0 bash tools/load/run-steady.sh`（分日志不覆盖 `fixture.log`），核验 `tools/load/verify.sql` 号源守恒全部 `PASS` 且脱敏后的 `summary-*.json` 归档入库并回写 `README.md`。
    *   离线多模型测试审计：实跑 `node tools/audit-tests-llm.mjs --dry-run` 与抽样实网调用，确认 `output/test-audit/audit-report.md` 及 `audit-report.json` 输出格式完整、脱敏正确且零仓库文件写入。

---

<!-- Provenance: Indicates initial structural drafting via EGM. -->

*Drafted with EGM*
