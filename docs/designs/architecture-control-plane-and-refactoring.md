# 愈爪宠物医院：架构控制面重建、模块化演进与契约规范化设计文档

* **Author:** chake111
* **Status:** Proposed
* **Date:** 2026-12-06

> **现状数据验证口径**：本文对现有代码缺陷与文件规模的陈述均基于对仓库源码、`contracts/openapi.json`、`sql/01_schema.sql`、`compose.yaml`、`.github/workflows/*`、`.guardrails/*`、`tools/*` 的静态核查，以及 `@chake111` 与 `yuzhua-ai-bot` 身份下的只读 `gh api` 实测查询（已核实 `main` 旧版 Branch Protection、Repository Rulesets 与 `production` 环境现状）；本次设计阶段未在本地执行编译、测试或压测。

---

## Overview

本设计面向「愈爪宠物医院」单机容器化单体系统（`mysql:8.4` + Spring Boot 4.1.3 / JDK 25 后端 + Nginx 静态前端 + 本地 `/app/uploads` 持久化卷，无 Redis 与消息队列），服务单家宠物医院的三类角色（宠物主人、医生、管理员），无外部第三方 API 消费方，同时作为公开仓库（`chake111/yuzhua-pet-clinic`）承担求职与外部技术审阅展示用途。

当前项目由 1 名初级程序员配合 AI 编程代理持续维护。随着代码库和外围检查脚本增长，维护成本集中在两处矛盾：外围门禁脚本规模接近业务代码本身，但依然漏掉了多项鉴权、监控与覆盖率缺陷，导致维护者难以基于 CI 结果放手让 AI 自动合入常规变更。本设计的目标不是让人类逐行通读全部实现代码，而是按 **4 个有序阶段（Stage 0、Stage 1、Stage 2、Stage 3）** 重建一套围绕 **5 个架构控制面** 的工程体系：

1. **模块与规则隔离控制面**：保留既有的 `ServiceImpl` 与 `ARCH-02`（维持 [ADR-0013](../adr/0013-code-quality-types-and-architecture-guardrails.md) 边界），从 3 个高复杂度 Service 抽离零框架依赖的纯规则 `Policy` 类供快速单测与变异测试，抽离 `AdminUserDetailQuery` 消除 `SysUserService` 向上依赖；
2. **权限控制面**：将拦截器与 `ARCH-06` 升级为默认拒绝（Fail-Closed），以静态声明式全站权限基准表替代反射镜像断言测试，阻断未授权匿名写接口与非标准前缀访问；
3. **跨端契约控制面**：在 Stage 2 修复全部契约元数据与写参数校验缺陷（含 7 处状态/处置写接口直接切至 `PATCH` + `@Valid @RequestBody`）；全量剩余复数 REST 路径迁移与单 PR 切换 RFC 9457 `ProblemDetail` 作为紧随 Stage 3 的独立后续 RFC 推进（见 [Future Improvements](#future-improvements)）；
4. **核心不变量与可证伪门禁控制面**：保留真实 MySQL 集成测试与面向 7 个核心高风险目标的 `tier1` 强制变异门禁，补齐全部进程内反向负例测试夹具，使每条核心门禁均可在单测中验证回归；
5. **两级合入与受控发布控制面**：在 GitHub 公开仓原生能力上落地「Tier A 控制面变动强制 `@chake111` 审批，Tier B 纯实现变动全绿自动合入 `main`」，并将线上发布与镜像构建解耦为「`push` 自动构建推送不可变 SHA 镜像 + `workflow_dispatch` 人工触发并审批 `production` 部署 + 冒烟失败自动回滚」。

**分阶段实施路线**：先在 **Stage 0** 修复已证实的 P0 安全、监控、并发、部署回滚与门禁盲区；再在 **Stage 1** 剥离约 8,000 行重复注释检查与冗余离线脚本、收敛工作流并上线两级自动合入与 `production` 人工确认发布；随后在 **Stage 2** 完成 OpenAPI 元数据与 7 处 `PATCH` 契约修复、抽离 3 个纯 `Policy` 与 `AdminUserDetailQuery`；最后在 **Stage 3** 拆分前端热点视图与 `src/utils/` 域规则模块，并在构建期无损守住移动端首屏 `<= 85 KB gz` 边界。

---

## The Problem

全仓静态核查发现四类结构性问题：

### 1. 「全绿 CI」掩盖了已证实的安全、监控、并发、部署与门禁漏报通过（false pass）

当前门禁体系存在多处已被源码证实的绕过路径，无法直接启用自动合入：

* **鉴权边界存在默认放行（Fail-Open），且权限测试属于反射镜像断言**：
  * `AuthInterceptor` 命中 `@PublicEndpoint` 后直接放行，运行期未检查 HTTP 方法或 `allowMutation()`；`ARCH-06`（权限与匿名写限制规则）仅在 `allowMutation == true` 时核对 3 处认证白名单，未拦截 `allowMutation == false` 贴在非 `@GetMapping` 写方法上的情况。
  * `WebMvcConfig` 仅拦截 `/admin/**`、`/client/**`、`/common/**`，`AuthInterceptor` 对其余路径既对匿名请求默认放行，也未对已登录请求校验路径前缀。
  * `AuthInterceptorTest` 通过反射读取 Controller 注解并直接作为预期，且仅用 `"GET"` 和首个路径映射发起请求；一旦某管理端接口被误改为公开或放宽角色，测试仍会通过。
* **所有异常均返回 HTTP 200，导致线上错误率监控面板无 5xx 样本**：
  * `GlobalExceptionHandler` 与 `AuthInterceptor` 当前将全部错误包装在自定义 JSON 响应信封（`ApiResult` / `Result` / `OptionalResult` / `EmptyResult`，结构为 `{ code, msg, data? }`）中并以 HTTP `200 OK` 返回；而 Grafana 面板查询 `http_server_requests_seconds_count{status=~"5.."}`，导致服务端未捕获异常发生时错误率面板始终显示 `0%`。
  * 前端 `frontend/src/api/http.ts` 收到非 2xx 响应时跳过统一错误体解析与 401 重登逻辑；收到缺少数字 `code` 的 200 响应则静默返回 `undefined`。
* **覆盖率与变异门禁存在盲区，核心业务未纳入强制变异保护**：
  * `tools/check-diff-coverage.mjs` 遇到覆盖率报告中不存在的新增源文件时直接跳过，导致新增完全未被测试加载的业务文件时输出 `0 executable diff lines` 并漏报通过；同时脚本整包豁免后端 `config/`。
  * 现有 `.guardrails/mutation-policy.json` 将 6 个核心业务 Service 及前端 `consultPanelState.ts`、`consultSocket.ts` 全部划在 PR 不阻断的 Tier-2，Tier-1 反而混入了展示/辅助工具（`tableDensity.ts`、`demoPreset.ts`、`routeProgress.ts`），且 `ci.yml` 默认以仅提示模式（`advisory`）运行变异门禁。
  * 现有 10 条 ArchUnit 规则（见 [工程规范与门禁说明.md](../工程规范与门禁说明.md)）中，有 5 条（`ARCH-01`/`07`/`08`/`09`/`10`）缺少编译期反向负例夹具，`OpenApiContractTest` 的敏感字段防泄露检查也缺少负例夹具。
  * `.github/workflows/docker.yml` 触发浏览器 E2E 的路径过滤漏掉了 `security/`、`config/`、`mapper/`、`entity/`、`common/`、`resources/`；实测 `main` 旧版 Branch Protection 仅强制 3 项检查（`backend`、`frontend`、`LLM Comment Gate Verdict`，均绑定 GitHub Actions `app_id=15368`，`strict=false`），未将 E2E 与 `Trivy FS Scan` 列为必需检查。
* **线上分支保护与部署流水线存在人工瓶颈、审批冲突与回滚缺陷**：
  * 实测 `main` 旧版 Branch Protection 强制 `required_approving_review_count=1`（`require_code_owner_reviews=true`、`dismiss_stale_reviews=true`、`enforce_admins=true`），Repository Rulesets 为空（`[]`），所有普通 PR 均需人工审批；删除 `comment-quality-gate.yml` 前若未先从必需检查移除 `LLM Comment Gate Verdict` 将造成合入死锁。
  * 实测 `production` 环境已存在（`custom_branch_policies=true`），但无 `required_reviewers` 且 `can_admins_bypass=true`。现有 `.github/workflows/deploy.yml` 存在独立 `preflight` Job 绑定 `environment: production` 并阻塞上游 `build`；workflow 级 `concurrency` 在多 PR 自动合入时会产生队头阻塞；部署覆盖可变标签 `yuzhua-*:local`，冒烟未验证公开业务 JSON API，且在冒烟前即执行 `docker logout ghcr.io`，失败无自动回滚。
* **数据库约束与局部并发控制存在缺口**：
  * `medical_record.appointment_id` 仅有普通索引 `idx_appointment` 而无唯一约束；`DoctorService.remove()` 缺少停诊前置校验与医生行锁；`DoctorReviewService.submit()` 当前按无锁查询 → 插评价 → 锁预约顺序执行，与 `AppointmentService.finish()` 锁序相反，且默认 `REPEATABLE READ` 下并发更新评分存在快照丢更新风险；`NoticeService.remove(id)` 删除不存在记录时静默成功且与 `NoticeService.changeStatus`、`SysUserService.{updateProfile,changeStatus}`、`DepartmentService.changeStatus` 均缺少 `@Transactional`；本地上传目录缺少写入前可用磁盘空间校验与全站上传 URL 校验。
* **WebSocket 令牌传输、帧级事务放大与单机运行时缺陷**：
  * WebSocket 握手通过 URL 查询串传递 7 天主 JWT，迫使 Nginx 关闭 `/api/ws/` 访问与错误日志；`ConsultPush` 在事务 `afterCommit()` 调用带 `Propagation.REQUIRES_NEW` 的 `ConsultDeliveryGuard`（负责在出站推送前核验接收方账号与会话状态），叠加 `ConsultWebSocketHandler` 对 `PING` 二次查 `AccountGuard`（账号启用状态与令牌版本校验组件）、`chat()` 先 `join()` 查成员再 `send()` 与发送方重复核验，单条聊天消息至少触发 4 次独立数据库连接或事务。
  * `ConsultWebSocketHandler.runAs` 通过 `registry.find(user)` 反查连接发送错误帧，同账号异处重连瞬间可能把旧连接异常发给新连接；`ConsultService.unreadPeerIdsForUpdate` 无 `LIMIT` 上限，存在长事务锁表风险。

### 2. 外围检查脚本规模接近业务本体，单人维护成本过高

* 核心业务规模为 13 个后端 Service、13 张表（含 `scheduler_lease`）、20 个 Controller 与前端 101 个手写文件，但外围检查脚本、防绕过与离线巡检累计超过 11,000 行（9 个 Workflow、12 个 `.github/scripts/` 脚本、8 份 `.guardrails/` 配置与夹具、33 个 `tools/` 脚本）。
* 同一套注释规范在 Java AST 检查（`CommentGuardrailsTest.java`）、ESLint 插件（`eslint-plugin-comment-guard.mjs`）和基线脚本（`tools/comment-audit-baseline.mjs`）中重复实现了三遍，外加 4,600+ 行三模型 LLM 注释审批流和 3,400+ 行 40 模块变异棘轮与离线审计脚本，维护成本高于对架构正确性的收益。
* 仓库根目录缺少统一的本地校验入口——合并前全量校验（`L2`，需 Docker 容器运行集成测试）需手动切目录运行十余条命令；PR 校验结果分散在多个 Job 日志中。

### 3. 后端隐性耦合、前端热点视图与首屏手工白名单脆弱

* **后端结构耦合**：`AppointmentService`（702 行）、`ConsultService`（595 行）、`DoctorScheduleService`（471 行）将状态机规则与数据库编排混在同一类中，不利于脱离 Spring/MyBatis 做毫秒级纯逻辑单测与变异测试；`SysUserService` 耦合了 `PetService` 与 `AppointmentService` 做后台用户聚合详情查询。
* **前端热点文件与类型擦除**：`OrderDetail.vue`（729 行）在模板与多处 `computed` 中散落数字状态码 `0..4`；`DoctorDetail.vue`（515 行）与 `Booking.vue`（501 行）重复维护 60s 定时器与排班可约判定；`frontend/src/utils/`（22 个文件，约 1,800 行）混放领域状态机、WebSocket 客户端、表单规则与通用工具，且存在覆盖 OpenAPI 生成类型的手写弱类型接口。
* **首屏体积边界检查方式脆弱**：为守住 [ADR-0012](../adr/0012-frontend-cold-start-and-asset-delivery.md) 确立的移动端首屏 `<= 85 KB gz` 预算，`frontend/eslint.config.js` 手工维护了 4 份 `ENTRY_*` 文件列表拦截 `element-plus` 静态 `import`，但静态 import 规则会漏检 Vue `<template>` 中由 `unplugin-vue-components` 自动解析注入的 `<el-*>` 组件，且无法在无损模块图上校验入口依赖闭包。

### 4. API 契约工具链缺口与风格分裂

* **契约元数据与写参数校验缺口**：查询参数 DTO 缺少 `@ParameterObject`，导致前端 `schema.d.ts` 生成 `{ query: ... }` 嵌套结构并迫使手写 `FlattenQuery` 补丁；全部 92 个操作缺少显式 `operationId`（生成 `page_11` 等不稳定编号后缀）；控制器缺少 `produces = application/json` 与上传接口 `consumes = multipart/form-data` 声明；14 个响应 VO 存在过度标注 `@Nullable`；7 个写接口用 `@RequestParam` 传输业务状态与处置原因，绕过了 `ARCH-05` 请求体校验规则；存在恒抛 403 的废弃端点（`DELETE /admin/record/{id}`）、旧脚本专属端点（`POST /admin/consult/{id}/read`）、跨端查询 DTO 字段泄露以及不对称的后台 `profile` 响应（复用含 `token` 的 `LoginVo`）。
* **风格分裂**：基于当前基线的 79 路径 / 92 操作混用单复数与 `/page`/`/list`、问诊部分路径缺少 `/sessions`、病历与预约嵌套方向两端相反、不支持 `PATCH`、业务错误均包装在 HTTP 200 的自定义信封中。鉴于范围与风险隔离，本文先在 Stage 0/2 前置单一复数 `ws-tickets` 与 7 处 `PATCH` 及全部高信号契约修复，其余全量复数 REST 与 RFC 9457 `ProblemDetail` 迁移作为紧随 Stage 3 的独立 RFC 推进。

---

## Goals

1. **Stage 0 — 闭合当前已识别的 P0 安全、监控、并发、部署回滚与门禁盲区**：
   * 鉴权拦截器与 `ARCH-06` 升级为默认拒绝（Fail-Closed），补齐静态声明式全站权限基准表与精简毫秒级单测；
   * 服务端 5xx 故障恢复真实 HTTP 5xx 状态码以修复 Grafana 错误率面板，前端 `http.ts` 建立完整的非 2xx 与空响应契约；
   * 补齐增量覆盖率未追踪文件拦截、10/10 ArchUnit 规则与 OpenAPI 敏感字段防泄露的进程内负例测试夹具；
   * 为 `medical_record(appointment_id)` 建立数据库唯一约束并更新 [ADR-0004](../adr/0004-medical-record-lock-not-unique-key.md)，对齐 `DoctorReviewService` 锁序，加固 `DoctorService.remove`、缺失事务注解、上传可用磁盘空间守卫与上传 URL 校验；
   * WebSocket 改为单一复数接口签发 30s 一次性内存票据并恢复 Nginx WS 日志，消除帧级 `REQUIRES_NEW` 事务放大、入房顺序隐患与大未读量误清零；
   * `docker.yml` 覆盖全量后端运行态路径并前置短路与共享 Buildx 缓存；`deploy.yml` 拆除独立 `preflight`，将自动构建推送不可变 SHA 镜像与人工触发审批部署完全解耦，并补齐 `compose.yaml` 同步与冒烟失败自动回滚。
2. **Stage 1 — 建立低噪音、可控的两级自动合入与受控发布控制面**：
   * 剥离约 8,000 行重复注释检查、三模型 LLM 审批、40 模块变异棘轮、重叠离线 QA 脚本与 5 个多余工作流，将工作流收敛为 4 个（`ci.yml`、`docker.yml`、`security.yml`、`deploy.yml`），并在根目录提供跨平台 `check:l1` / `check:l2` 统一校验入口；
   * 以目录前缀版 `.github/CODEOWNERS` 锁定 4 类 Tier A 控制面与全部活跃门禁配置/元测试；按无死锁 5 步顺序切换 `main` Repository Ruleset（`required_approving_review_count=0`、`require_code_owner_review=true`、4 项必需检查均绑定 `integration_id=15368`）、删除旧版 Branch Protection，并配置 `production` 环境人工审批门；
   * `ci.yml` 保持只读权限 `contents: read`，于 `$GITHUB_STEP_SUMMARY` 输出中文控制面命中清单与门禁结果。
3. **Stage 2 — 完成后端契约规范化与纯规则 `Policy` 抽离**：
   * 完成查询 DTO `@ParameterObject`（原 8 个拆为 10 个并直接消除前端 `FlattenQuery`）、确定性 `operationId`、`produces`/`consumes`、14 个 VO 投影安全非空收敛、不含 `token` 的 `AdminProfileVo`、7 处写接口直接升级 `@PatchMapping` + `@Valid @RequestBody`、删除 2 个废弃端点、清理 [ADR-0001](../adr/0001-consult-decoupled-from-appointment.md) 残留 `sessionId` 以及移除 `OpenApiConfig` 异常静默吞没；
   * 保留 `ServiceImpl` 与 `ARCH-02`，从 3 个高复杂度 Service 抽离零框架纯 `Policy` 类纳入 `tier1` 强制 PIT 变异测试，并抽离 `AdminUserDetailQuery` 并列注入既有 `AdminUserController` 解除 `SysUserService` 向上依赖。
4. **Stage 3 — 拆分前端热点视图与域规则目录，构建期自动守住首屏边界**：
   * 从 `OrderDetail.vue` 拆出纯函数 `appointmentViewState.ts` 纳入 `tier1` 强制 Stryker 变异测试（连同既有 2 项与后端 4 项组成全仓 7 个核心变异目标）；从 `DoctorDetail.vue` 与 `Booking.vue` 抽出共用 `useDoctorSchedules.ts`；
   * 将 `frontend/src/utils/` 中的 7 个纯域模块与 1 个实时模块分别迁至 `src/domain/`、`src/realtime/`（保留非 Store 的 14 个工具模块在 `src/utils/`，不制造跨层循环），收敛弱类型接口并同步更新覆盖率与 ESLint 依赖边界；
   * 删除 `eslint.config.js` 4 份手工 `ENTRY_*` 列表，在既有 `vite.config.ts` `elementPlusLayer()` 插件的 Rollup `generateBundle` 钩子中无损拦截首屏 `element-plus` / `@element-plus/icons-vue` / `echarts` 泄露，继续守住 `<= 85 KB gz` 预算。

---

## Non-Goals

* **不引入分布式架构或外部中间件**：继续维持单机 Docker Compose 单体部署，不引入 Redis、消息队列、分布式注册中心或独立网关；保留 `SchedulerLease`（[ADR-0011](../adr/0011-scheduler-db-lease.md)）仅作为单机滚动重启防重入锁，并在配套文档中明确该单机定位边界。
* **不新增重型扫描工具或 LLM 审校门禁**：不再引入外部 SaaS 静态分析平台、新的大模型评审工作流或注释风格强卡点。
* **不做 Clean / Hexagonal / DDD 全仓重写，也不推翻 [ADR-0013](../adr/0013-code-quality-types-and-architecture-guardrails.md) 拆除 `ServiceImpl` 或执行 10 包垂直包级私有重构**：保留常规 Service 结构与既有 43 行 `ARCH-02`，仅抽离 3 个零框架纯 `Policy` 与 `AdminUserDetailQuery`。
* **不开放无差别自动合入与无人值守上线**：触及 Tier A `CODEOWNERS` 的 PR 未经 `@chake111` 审批不得合入；线上生产发布必须经维护者以 `workflow_dispatch` 触发并在 GitHub `production` 环境手动批准。
* **不在本期捆绑全量剩余复数 REST、RFC 9457 `ProblemDetail` 与非 P0 业务微优化**：本期仅前置新建/改造接口的终态形态（`ws-tickets` 与 7 处 `PATCH`）；其余路径复数化、单 PR 切换 `ProblemDetail` 与脚本路径扫描器留待独立后续 RFC；非 P0 交互/查询微优化留待 Stage 1 上线后由独立 Tier B 自动合入 PR 消化。
* **不在容器内层 Nginx 猜测双层反代网桥 IP 做限流**：容器位于宿主机外层 HTTPS Nginx 之后，基于客户端真实 IP 的限流配置下沉至宿主机外层 Nginx（在 `docs/部署步骤.md` 补充推荐片段），容器 `default.conf` 不引入脆弱的内网 CIDR 猜测。
* **不自建后端枚举字典下发接口**：继续由 `frontend/src/utils/dict.ts` 维护展示文案与语义色，对存在后端 `CodedEnum`（项目业务码枚举接口）的字典通过 OpenAPI 生成联合类型做编译期穷举校验。
* **不修改三类受保护历史记录**：不改动 `docs/test-evidence/**` 既有日期目录、`JwtUtils.java` 中的历史弱密钥黑名单以及 `docs/品牌沿革.md` 的旧名记录。

---

## Open Questions

前期识别的 6 项设计未知点已全部收口，当前无阻塞实施的未决问题（其中前 5 项经源码与只读 `gh api` 核查定案，第 6 项因否决 Alternative B 而被规避、未做编译实测）：

1. **GitHub 线上保护与环境现状** → 见 [Technical Plan §3.3](#33-目录前缀-tier-a-控制面ruleset-策略与无死锁-5-步切换)；
2. **CI 必需检查命名与非运行态 PR 短路** → 见 [Technical Plan §2.5](#25-e2e-前置短路buildx-缓存复用与解耦式不可变-sha-发布回滚) 与 [§3.2](#32-收敛后的-4-个工作流4-项必需检查与统一本地入口)；
3. **WS 票据接口与内存存储形态** → 见 [Technical Plan §2.4](#24-数据库约束锁序websocket-票据与磁盘边界) 与 [Alternative I](#alternative-i将-websocket-30s-一次性票据存入-mysql-独立表而非单机内存)；
4. **限流落点与上传磁盘守卫** → 见 [Technical Plan §2.4](#24-数据库约束锁序websocket-票据与磁盘边界) 与 [Alternative G](#alternative-g在-java-侧实现-ratelimitfilter容器内层反代限流上传内存计数或-ws-5-秒账号状态缓存)；
5. **全量 REST / `ProblemDetail` 排期** → 见 [Alternative E](#alternative-e在-stage-2-修完契约缺陷后放弃全量-rest-与-problemdetail-改版或将其与-stage-03-捆绑在同一文档实施) 与 [Future Improvements](#future-improvements)；
6. **Stage 2 模块化形态（含 JDK 25 非 `public` Mapper 代理兼容性）** → 已在 [Technical Plan §4.2](#42-纯规则-policy-抽离与聚合查询解耦) 与 [Alternative B](#alternative-b在-stage-2-去-serviceimpl全量-cqrs-拆分或执行-10-包垂直包级私有重构) 定案，保持 `public` Mapper，未涉及非 `public` 代理路径（该兼容性项未在 JDK 25 编译实测，属架构规避）。

---

## Critical User Journeys (CUJs)

### CUJ 1：AI 代理完成常规业务或界面改动（Tier B）并全自动合入 `main`

* **Given**：Stage 1 已生效——`main` Ruleset 配置为 `required_approving_review_count=0`、`require_code_owner_review=true`、`strict_required_status_checks_policy=true` 并开启 Auto-Merge；目录前缀版 `.github/CODEOWNERS` 锁定 4 类 Tier A 控制面；代理以 `yuzhua-ai-bot` 身份基于最新 `main` 建分支。
* **When**：代理完成常规功能优化或缺陷修复，未触及任何 Tier A 路径，推送分支创建 PR 并开启 Auto-Merge。
* **Then**：
  * CI 运行 4 项必需检查：`backend`、`frontend`（含增量覆盖率与核心目标 `tier1` 强制变异）、`compose-build-and-smoke`（命中运行态路径时跑独立栈 E2E 与镜像 Trivy，纯文档/纯单测 PR 快速校验 Compose 配置后短路通过）及 `Trivy FS Scan`；
  * `$GITHUB_STEP_SUMMARY` 输出中文变更摘要，标明「未命中 Tier A 控制面」与核心门禁状态；
  * 4 项检查全部通过且分支基于最新 `main` 后，GitHub 自动 Squash Merge 合入 `main` 并删除源分支，维护者无需手动审批；若触及运行态代码，仅后台自动构建推送新 SHA 镜像，线上生产环境不自动变更。

### CUJ 2：AI 代理触及架构控制面（Tier A）并由维护者高层审批

* **Given**：同 CUJ 1 环境配置；维护者审阅控制面边界与契约差异。
* **When**：代理提交的 PR 修改了任一 Tier A 路径（如 `contracts/openapi.json`、`EndpointAuthMatrixTest.java`、`sql/**`、`ArchitectureRulesTest.java`、`frontend/tests/meta/**` 或 `.github/**`），推送并开启 Auto-Merge。
* **Then**：
  * GitHub 因命中 `.github/CODEOWNERS` 自动请求 `@chake111` 审核并阻断自动合入，即使 4 项必需检查已通过仍保持等待状态；
  * `$GITHUB_STEP_SUMMARY` 与 GitHub 原生 CODEOWNERS 视图展示命中的控制面路径类别；
  * 若后续代理再次推送提交，旧审批自动作废（`dismiss_stale_reviews_on_push=true`）；
  * 维护者核对控制面 diff 批准后，PR 自动以 Squash Merge 合入 `main`。

### CUJ 3：维护者通过进程内负例测试套件验证核心门禁可证伪性

* **Given**：Stage 0（及 Stage 3）已补齐全部核心门禁的进程内反向失败夹具测试。
* **When**：维护者在本地（`npm run check:l1` 或分别执行后端 `mvn test` 与前端 `npm run test`）或 CI 运行测试。
* **Then**：
  * 后端 `ArchitectureRulesTest` 对全部 10 条规则运行编译期违规夹具并断言抛出 `AssertionError`；
  * `OpenApiContractTest` 对含 `password`/`tokenVersion` 的模拟 Schema 断言敏感字段防泄露检查触发拦截；
  * `AuthInterceptorTest` 对缺 `@RequireRole` 的管理端桩类、匿名写请求与非标准前缀越权断言拒绝；
  * 前端 `diff-coverage.test.mjs` 对新增零覆盖可执行文件断言失败、对纯接口/纯类型断言不误报；Stage 3 `bundle-budget.test.mjs` 对模拟 Rollup `OutputBundle` 入口泄露 `element-plus` / `@element-plus/icons-vue` / `echarts` 断言拦截，且对含 `@layer element-plus` 的 CSS 不误报；
  * 负例夹具目标耗时为数秒级，不修改工作区与 Git 状态，对应受测规则回归即在 CI 阻断合入。

### CUJ 4：维护者按需触发生产发布，并在活站冒烟失败时自动回滚

* **Given**：`main` 已合入一个或多个 PR，且 `deploy.yml` 的 `build` Job 已自动构建并推送不可变镜像 `SHA_NEW` 至 GHCR；若包含数据库迁移，维护者已先在生产库执行迁移脚本；远端 `.last-good-release` 与 `.last-good-compose.yaml` 记录当前健康基线 `SHA_OLD`。
* **When**：维护者在 GitHub Actions 手动发起 `Deploy` 的 `workflow_dispatch`（传入已推送的 `image_tag = SHA_NEW` 跳过重复构建，或留空现构建 `main` HEAD），并在 `environment: production` 人工审批门点击批准。
* **Then**：
  * `deploy` Job 检出对应 SHA 的 `compose.yaml` 同步至宿主机，拉取 `SHA_NEW` 并写入 `.release.env`，通过 `--env-file .env --env-file .release.env` 启动容器，随后执行健康检查、压缩/缓存响应头检查与只读公开业务 JSON API（`/api/client/catalog/home`）冒烟校验；
  * **成功路径**：冒烟全部通过后原子更新 `.last-good-release` 与 `.last-good-compose.yaml`，清理 GHCR 登录态与临时 SSH 密钥，部署成功，Grafana 持续采集真实 HTTP 5xx 与延迟指标；
  * **失败路径**：若进入容器切换后活站冒烟失败且远端存在 `.last-good-release`，回滚步骤自动恢复旧 `compose.yaml` 与 `.release.env` 重启并复核 `/api/actuator/health/readiness` 与 `/healthz` 返回 HTTP 200，随后执行登录态与密钥清理，并仍以 `FAILED` 状态结束该 Job 以触发告警。

### CUJ 5：宠主弱网首屏、并发抢号与实时问诊核心链路不退化

* **Given**：项目依次完成 Stage 0–Stage 3 改造。
* **When**：宠物主人在移动弱网下打开首页并浏览预约；多名宠物主人并发争抢同一排班最后 1 个号源；宠物主人与医生通过 WebSocket 实时收发图文消息并同步已读；医生为已接诊预约填写病历并完成接诊，管理员在后台维护排班与审核问诊。
* **Then**：
  * 首屏静态资源体积维持 `<= 85 KB gz` 硬性上限，构建期无损阻断入口引入 `element-plus` / `@element-plus/icons-vue` / `echarts`；
  * 并发抢号不超卖、幂等重试返回同一预约单；同一预约单在数据库唯一约束与行锁双重保护下不会生成重复病历；
  * WebSocket 握手改用 30s 一次性短期票据不再暴露长期主 JWT，心跳与消息推送不再触发帧级 `REQUIRES_NEW` 事务放大，消息顺序、断线重连与大未读量角标保持一致；
  * 服务端 5xx 故障如实反映在 Grafana `status=~"5.."` 监控面板中。

---

## Technical Plan (Architecture)

本节按「总体控制面与运行态拓扑 → Stage 0 至 Stage 3 逐阶段架构设计」展开，完整的 `.github/CODEOWNERS` 文本与逐文件变更清单见 [Detailed Implementation Plan](#detailed-implementation-plan)。

### 1. 总体架构与 5 个控制面拓扑

工程体系分为「开发与治理控制面」与「单机运行态单体」两层。维护者日常仅介入 Tier A 控制面 PR 审批与 `workflow_dispatch` 生产发布批准两个决策点；其余实现细节由 5 个控制面与自动化门禁保障。

```mermaid
flowchart TB
    subgraph Governance["开发与治理控制面（GitHub + 4 个核心工作流）"]
        Bot["yuzhua-ai-bot 发起 PR"]
        CI["ci.yml: backend + frontend（含权限矩阵 CP2、OpenAPI 契约 CP3、7 目标 tier1 强制变异 CP4 与 Step Summary）"]
        E2E["docker.yml: compose-build-and-smoke（运行态前置短路 + 共享 Buildx 缓存 + 镜像 Trivy + 独立栈 E2E）"]
        SEC["security.yml: Trivy FS Scan（必需检查） + CodeQL"]
        Ruleset["main Ruleset（approving=0 + codeowner=true + strict=true + 4 项必需检查）"]
        TierA["命中 Tier A CODEOWNERS（CP5）：安全/契约/SQL/门禁/元测试/构建/部署"]
        TierB["未命中 CODEOWNERS：纯业务实现/界面/单测"]
        HumanPR["@chake111 审阅控制面变更并批准"]
        AutoMerge["GitHub Auto-Merge（Squash + 删源分支）"]
        Main["main 分支"]
        BuildPush["deploy.yml: build（push 自动构建推送不可变 SHA 镜像至 GHCR）"]
        ManualDispatch["workflow_dispatch + environment: production（Required Reviewers = @chake111）"]
        SSHDeploy["deploy: 同步 compose.yaml -> 拉 SHA -> 业务 API 冒烟 -> 更新基线 / 失败配套回滚"]

        Bot --> CI & E2E & SEC
        CI & E2E & SEC --> Ruleset
        Ruleset --> TierA & TierB
        TierA --> HumanPR --> AutoMerge
        TierB --> AutoMerge
        AutoMerge --> Main --> BuildPush
        BuildPush -.->|就绪镜像 SHA| ManualDispatch
        ManualDispatch --> SSHDeploy
    end

    subgraph Runtime["单机容器运行态（Docker Compose）"]
        Browser["浏览器（首屏 <= 85 KB gz + Rollup 入口边界校验）"]
        HostProxy["宿主机外层 HTTPS Nginx（真实 IP 限流建议落点）"]
        Nginx["容器 Nginx（原样透传 /api + 恢复 WS 日志 + 隔离 actuator）"]
        App["Spring Boot 4.1 单体（context-path: /api + Fail-Closed + 纯 Policy CP1 + 内存 WS 票据）"]
        DB["MySQL 8.4（行锁序 + 病历唯一约束 + 13 张表）"]
        Vol["本地卷 /app/uploads（可用磁盘空间守卫）"]
        Obs["Prometheus + Grafana（真实 HTTP 5xx 告警）"]

        Browser --> HostProxy --> Nginx --> App
        App --> DB & Vol
        Obs -.-> App
    end

    SSHDeploy -.->|同步编排与不可变镜像| Runtime
```

### 2. Stage 0：P0 安全、监控、并发、部署回滚与门禁盲区修复

Stage 0 不调整现有包结构，专注关闭所有已证实的 P0 漏洞与门禁漏报通过，为后续自动化治理建立可信基线。

#### 2.1 `/api` 路由归属、鉴权 Fail-Closed 与声明式权限基准表

* **`/api` 前缀归属（与仓库现状一致）**：后端 `application.yml` 显式配置 `server.servlet.context-path: /api`；容器 Nginx（`deploy/nginx/default.conf`）与前端 Vite 开发代理均**原样透传 `/api/...` 不做前缀剥离**。Spring MVC 控制器与 `WebMvcConfig` 拦截器模式基于 Servlet 相对路径声明（不带 `/api`），而 `HttpServletRequest.getRequestURI()` 包含 `/api`，因此 `AuthInterceptor` 必须继续先剥离 `request.getContextPath()` 再按受控前缀判定。
* **`WebMvcConfig` 与 `AuthInterceptor` Fail-Closed**：
  * `WebMvcConfig` 拦截路径扩至 `/**`，精确排除框架、监控与公开静态前缀：`/error`、`/actuator/health/**`、`/actuator/prometheus`、`/actuator/metrics/**`（后两项在公网已由容器 Nginx 返回 404 隔离，内网供 Prometheus 与 `ObservabilityIT` 访问）、`resourcePattern() + "/**"`（复用既有上传静态路径配置，不硬编码 `/uploads/**`）、`/v3/api-docs/**`、`/swagger-ui/**`、`/swagger-ui.html`、`/ws/**`。
  * `AuthInterceptor.preHandle` 命中 `@PublicEndpoint` 后，先校验 HTTP Method：若非只读方法（`GET`/`HEAD`/`OPTIONS`）且 `allowMutation() == false`，运行期直接调用 `reject` 拒绝（业务 `code=403`）。
  * 对未命中 `@PublicEndpoint` 的 `HandlerMethod`：无有效 JWT 返回业务 `code=401`；已携带有效 JWT 但剥离 `contextPath` 后的路径不属于 `/admin/`、`/client/`、`/common/` 三个受控前缀的，同样默认拒绝返回业务 `code=403`。仅非 `HandlerMethod` 放行，交由 Spring MVC `ResourceHandler` 抛出 `NoResourceFoundException` 并经 `GlobalExceptionHandler.handleNotFound` 输出业务 `code=404`。
* **`ARCH-06` 升级**：保留对全站 `@RestController` 中 `allowMutation == true` 仅限 3 处认证入口的白名单检查，新增校验：禁止任何非 `@GetMapping` 处理器方法标注 `allowMutation == false` 的 `@PublicEndpoint`。
* **纯单测 + 声明式全站权限基准表互补**：
  * **精简 `AuthInterceptorTest`**：移除反射读取 Controller 注解生成预期的镜像断言循环，保留并补齐毫秒级纯单测（覆盖缺 `@RequireRole` 管理端桩类、匿名写拒绝、非标准前缀已登录拒绝、非 `HandlerMethod`、`OPTIONS`、过期/篡改令牌、`AccountGuard=false` 与 `afterCompletion` 清理），供 PIT 变异门禁快速执行。
  * **新增 `EndpointAuthMatrixTest`（标注 `@Tag("meta")`）**：复用类似 `OpenApiContractTest.MinimalOpenApiConfig` 的无库 Spring MVC 切片加载全站 `@RestController`、`WebMvcConfig` 与 `AuthInterceptor`，以静态常量表声明全站全部 `(HttpMethod, PathTemplate, AuthPolicy)`（覆盖 7 档策略：`PUBLIC`、`PUBLIC_MUTATION`、`CLIENT_ONLY`、`ADMIN_ONLY`、`DOCTOR_ONLY`、`STAFF_ANY`、`ANY_AUTHENTICATED`，Stage 0 共 93 条操作，Stage 2 删 2 条后为 91 条）。分两阶段验证：① 与 `RequestMappingHandlerMapping` 注册并展开的全部端点（排除 `BasicErrorController` 与 springdoc 控制器）1:1 双向一致；② 逐行构造带 `contextPath("/api")` 的 `MockHttpServletRequest`，经 `RequestMappingHandlerMapping.getHandler(req)` 获取真实 `HandlerExecutionChain` 并执行其拦截器 `preHandle`（4 种身份：匿名、`CLIENT`、`DOCTOR`、`ADMIN`），直接断言放行或拒绝及业务 `code`（`401`/`403`），无需触达控制器业务体与请求体反序列化，因此无需在 `backend/pom.xml` 中新增 PIT 排除项。

#### 2.2 真实 HTTP 5xx 监控恢复与过渡期错误协议约定

* **Stage 0–3 响应状态码与业务 `code` 统一口径**：
  * **服务端 5xx 故障（真实 HTTP 5xx）**：`GlobalExceptionHandler` 对未捕获异常返回真实 `HTTP 500` + `EmptyResult.fail(500, msg)`；对 `code >= 500` 的 `BizException`（如磁盘空间不足 `503` 或写盘 I/O 异常 `500`）返回对应真实 `HTTP 5xx` + `EmptyResult` JSON，恢复 Prometheus/Grafana `http_server_requests_seconds_count{status=~"5.."}` 样本采集。
  * **全部业务 4xx（过渡期统一 `HTTP 200` + JSON 业务码）**：Stage 0–3 期间，所有 4xx 业务与鉴权错误（含 `code=400/401/403/404/429`，包括 `AuthInterceptor` 鉴权拒绝与 `WsTicketStore` 满载 `BizException(429)`）统一保持 `HTTP 200` + `EmptyResult`/`ApiResult` JSON，避免与未来全站迁移产生半套 4xx 分叉；待紧随 Stage 3 的独立 `ProblemDetail` RFC 一次性切至真实 HTTP 4xx 与 `application/problem+json`。
* **前端 `http.ts` 四象限响应矩阵**：
  1. `HTTP 204 No Content`：直接返回 `undefined`；
  2. 其余 `HTTP 2xx`：响应体为空或缺少合法数字 `code` 字段时抛出协议异常（不再静默返回 `undefined`）；含数字 `code !== 200` 时按既有业务错误逻辑抛出带 `.code` 的错误并遵循 401 强制重登与 `cfg.silent`；
  3. 非 2xx 且响应体为合法业务 JSON（含数字 `code`）：提取后端 `msg` 构造带 `err.code` 的错误抛出，严格遵循 `cfg.silent`（不弹 toast）并兼容 `401` 重登；
  4. 非 2xx 且响应体非 JSON（如网关 `502`/`504`/`413` HTML 页）：降级构造带 `err.code = response.status` 的通用错误文案抛出并遵循 `cfg.silent`，避免 `JSON.parse` 报错掩盖原状态。

#### 2.3 门禁盲区修补与进程内负例验证

* **`tools/check-diff-coverage.mjs` 防未追踪文件跳过与简化检测**：
  * 受检目标源文件变更有效行非空、但在 JaCoCo / LCOV 报告中缺失时，不再跳过，改为按有效代码行计入未覆盖并输出 `UNTRACKED_IN_COVERAGE` 触发检查失败。
  * **避免纯声明文件误报**：TS 侧直接调用 Node 22 内置 `node:module` 的 `stripTypeScriptTypes(source, { mode: 'strip' })` 判定剥离类型后是否存在可执行语句（零手写正则）；Java 侧依据 `jacoco.xml` 与编译产物字节码指令判定，跳过无可执行指令的纯 `interface`/`@interface`。
  * 直接从后端路径排除正则中移除 `config`（增量覆盖仅评估当前 PR 改动行，未改动的纯 Bean 装配类不受影响，改动到 `SlowSqlInterceptor`、`WebMvcConfig`、`OpenApiConfig` 等含逻辑配置类时即自动纳入 80% 增量覆盖检查），同步更新 `diff-coverage.test.mjs`。
* **补齐全部进程内反向负例夹具**：
  * `ArchitectureRulesTest` 为当前缺少负例的 `ARCH-01`/`07`/`08`/`09`/`10` 各补 1 个编译期违规夹具类并断言抛出 `AssertionError`，使全部 10 条规则均具备负例回归校验。
  * `OpenApiContractTest` 补充含 `password`/`tokenVersion` 字段的模拟 Schema 负例测试，验证敏感字段防泄露检查可触发拦截。

#### 2.4 数据库约束、锁序、WebSocket 票据与磁盘边界

* **数据库唯一约束与锁序不变量**：
  * 新增数据库迁移将 `medical_record(appointment_id)` 普通索引替换为唯一约束 `uk_medical_record_appointment`（前置查重扫描全表含 `deleted = 1` 软删行，明确人工软删后须物理归档不可对同预约新建第二条有效病历），同步更新 `sql/01_schema.sql`、运行 `python tools/gen_data_model.py` 重生成 `docs/数据模型.md` 并将 [ADR-0004](../adr/0004-medical-record-lock-not-unique-key.md) 标注为已被本迁移替代；`AppointmentService.lockForWrite` 标注 `@Transactional(propagation = Propagation.MANDATORY)`。
  * **`DoctorService.remove` 停诊前置校验与并发删改防护**：在 `@Transactional(isolation = Isolation.READ_COMMITTED)` 内先锁医生行（`selectByIdForUpdate`），强制要求 `status == EnableStatus.DISABLED` 后再核查无关联数据执行删除。预约/排班/问诊入口均已拒绝停诊医生，从而无需在高频抢号热路径加 `doctor` 行锁；将极窄的「管理员停诊前瞬间已在途的建排班/建问诊事务」作为已知可接受边界保留，不引入跨表共享锁。
  * **`DoctorReviewService` 锁序与隔离级别对齐**：`submit()` 改为在插入 `doctor_review` 前先调用 `appointmentService.lockForWrite(appointmentId)` 校验归属，确保 `submit()` 与 `changeStatus()` 均按 `appointment -> doctor_review -> doctor` 锁序执行（`doctorMapper.selectByIdForUpdate` 置于 `refreshStats` 紧前），消除与 `AppointmentService.finish()` 之间的 AB-BA 锁序反转风险；`submit()`、`changeStatus()` 与 `DoctorService.refreshStats()` 统一显式使用 `@Transactional(isolation = Isolation.READ_COMMITTED)` 避免 `REPEATABLE READ` 下并发更新评分的快照丢更新。
  * **补齐缺失事务与存在性校验**：`NoticeService.remove(id)` 先调用 `require(id)`（不存在抛业务 404）并补 `@Transactional`；`NoticeService.changeStatus`、`SysUserService.{updateProfile,changeStatus}`、`DepartmentService.changeStatus` 补 `@Transactional`。
  * **可用磁盘空间守卫与上传 URL 校验**：`AppProperties.upload` 补充 `@Valid` 并新增 `minFreeBytes`（默认 `512 MB`）；`FileStorageService.store()` 在查询可用空间前先确保 `Files.createDirectories(base)`（并支持注入可用空间提供者便于单测覆盖 `503` 分支），若剩余空间扣除当前文件后低于 `minFreeBytes` 则抛 `BizException(503, ...)` 返回真实 HTTP 503。拆分 `validateSingleUploadUrl`（单图字段如头像、封面、`ConsultService.send(IMAGE)`，校验以 `yuzhua.upload.url-prefix` 默认值 `/api/uploads` 加 `/` 开头且拒绝逗号、`..`、`\`、`%2e`、空白、`?`、`#`）与 `validateUploadUrls`（逗号多图字段如症状图、病历图、评价晒图、问诊图，切分后逐项复用单图校验），覆盖全部 8 个含图片字段的 Service。
* **WebSocket 30s 一次性票据与无缓存事务治理**：
  * **单机内存票据 `WsTicketStore`**：使用有界 `ConcurrentHashMap`（上限 `10,000`，满载堆占用约 2 MB，TTL `30s`，32 字节 `SecureRandom` Base64URL 令牌，`remove()` 原子一次性消费），采用 `issue()` 内基于阈值/时间窗口的惰性过期清理 + 注入 `Clock`（不引入后台 `ScheduledExecutorService` 或 `@Scheduled`，严格遵守 `ARCH-08`）；清理后仍满上限时抛 `BizException(429, ...)`。
  * **单一跨端复数端点与前端依赖注入**：复用既有 `/common/upload` + `api/common.ts` 跨端模式，新建单一 `POST /common/consult/ws-tickets`（允许 `TokenType.CLIENT` 与 `UserRole.DOCTOR`，纯 `ADMIN` 角色拒绝返回业务 403）；前端 `api/common.ts` 新增 `issueConsultWsTicket(kind)`，由 `ConsultPanel.vue` 通过构造函数 `issueTicket` 回调注入 `consultSocket.ts`（`consultSocket.ts` 零 `api/*` 导入，保持跨端隔离与 Node 22 原生 ESM 单测可执行）。`consultSocket.ts` 维护单调递增 `connectGeneration` 防止 `close()` 期间在途换票建立残留连接；收到换票业务 `err.code` 为 `401`/`403`（`401` 沿用 `http.ts` 清理 token 重登，`403` 静默）或 WS 建连后收到 `CloseEvent.code === 1008`（策略拒绝/账号停用）时立即进入终态停止重连。`WsHandshakeInterceptor` 统一仅认 `?ticket=` 经 `WsTicketStore.consume` + `AccountGuard.active` 鉴权，移除 `?token=` 与 `Authorization` 请求头主 JWT 解析及 `JwtUtils` 依赖；容器 `deploy/nginx/default.conf` 恢复 `/api/ws/` 访问与错误日志。
  * **无缓存消除帧级 `REQUIRES_NEW` 与入房顺序修复**：① `ConsultDeliveryGuard` 由 `Propagation.REQUIRES_NEW` 改为 `@Transactional(propagation = Propagation.NOT_SUPPORTED)`（挂起 `afterCommit` 残留事务同步而不新开数据库事务；不引入账号缓存过期窗口，对端每次 `checkBusiness` 执行 `accountGuard.active()` 与 `sessionMapper.selectById()` 两次独立短连接借还）；② 反转 `ConsultWebSocketHandler` 中 `chat()` 与 `read()` 顺序——先调用 `consultService.send()` / `markRead()`（在写事务锁内完整校验成员与处置状态），成功后再调用免查库的 `ensureJoined(conn, sessionId)` 加入房间，消除未授权入房窗口；③ 在 `ConsultPush` 新增包级私有 `sendVerified(Conn, ConsultWsServerFrame)` 专用于同步入站链的 `PING`→`PONG`、发送方 `AckFrame` 与 `broadcast` 中对发送方自身 `c == conn` 的 `MsgFrame` 回显（严禁用于异步 `afterCommit` 广播，由 `ConsultPushTest` 固化边界），并在入口账号失活分支直接关闭连接不再调 `err()`。
  * **连接错误隔离与大未读量保护**：`ConsultWebSocketHandler.runAs` 直接持有当前入站 `Conn` 引用发送错误帧，并以 `TraceIdFilter.runWithTraceId` 包裹 `afterConnectionEstablished`、`handleTextMessage`、`afterConnectionClosed` 及 `AppointmentSweepTask` 入口；`ConsultService.unreadPeerIdsForUpdate` 增加 `LIMIT 500`，返回条数 `< 500` 时归零角标，返回 `== 500` 时调用 `refreshUnread(sid)` 按真实剩余未读行数回写。

#### 2.5 E2E 前置短路、Buildx 缓存复用与解耦式不可变 SHA 发布回滚

* **`docker.yml` 运行态前置短路与共享 Buildx 缓存**：保持 `docker.yml` 无 workflow 级 `paths:` 过滤（确保 Ruleset 必需检查对纯文档 PR 不会持续挂起），但将 `git diff` 变更判定前置到 `checkout` 之后、Buildx 之前，并把监控路径扩至覆盖全量 `backend/src/main/` 与 `backend/pom.xml`。未命中运行态路径的 PR 仅执行 `docker compose config --quiet` 即快速通过；命中运行态路径时，引入 `docker/setup-buildx-action` 与 `docker/build-push-action`（`load: true`，复用 `deploy.yml` 既有的 `scope=yuzhua-backend` 与 `scope=yuzhua-web` 缓存空间并传入 `VITE_DEMO_PASSWORD=123456`），再执行 `docker compose up -d --no-build --wait` 与独立栈 Playwright E2E。
* **`deploy.yml` 构建与人工发布解耦及配套回滚**：
  * **移除独立 `preflight` Job**：将其密钥与远端目录校验并入 `deploy` 首步，保持构建 Job ID 为 `build`（`name: build-and-push`）、无 `needs: preflight` 且不绑定 `environment: production`，避免在构建前被人工审批门阻断。
  * **解耦触发消除队头阻塞**：`push` 到 `main`（遵守 `paths-ignore`）仅自动执行 `build` 推送不可变 `<SHA>` 镜像至 GHCR；`deploy` Job 仅响应 `workflow_dispatch`（配合 `!cancelled()`，支持传 `inputs.image_tag` 跳过构建直接部署或回滚任意历史 SHA），绑定 `environment: production` 与 Job 级 `concurrency: { group: production-deploy, cancel-in-progress: false }`（超时 30 分钟）。该模型消除了 Tier B 多 PR 连续自动合入时的待审批队头阻塞，也消除了 Stage 0 在手工跑完数据库迁移前误触发自动发布的竞态。
  * **编排同步、双 env 文件与安全回滚闭环**：`compose.yaml` 镜像参数化为 `${YUZHUA_BACKEND_IMAGE:-yuzhua-backend:local}` 与 `${YUZHUA_WEB_IMAGE:-yuzhua-web:local}`。`deploy` Job 先 `actions/checkout` 目标 SHA 并将 `compose.yaml` 同步至远端 `$DEPLOY_PATH/compose.yaml`，登录 GHCR 拉取不可变镜像、写入 `.release.env` 并用 `docker compose --env-file .env --env-file .release.env up -d --no-build --wait --wait-timeout 360` 启动（保留宿主机 `.env` 密钥），进入切换后置位 `switched=true`；活站冒烟增加 `GET /api/client/catalog/home` 业务 JSON 断言；**仅冒烟全部通过后**原子更新 `.last-good-release` 与 `.last-good-compose.yaml`；若 `switched == 'true'` 且冒烟失败且存在 `.last-good-release`，自动恢复旧 `compose.yaml` 与 `.release.env` 重启并复核 `/api/actuator/health/readiness` 与 `/healthz` 返回 HTTP 200，仍以 `FAILED` 结束告警；将 `docker logout ghcr.io` 与本机 SSH 密钥清理统一后移至冒烟与回滚路径完全结束后的 `if: always()` / `trap` 步骤，确保回滚拉镜不因提前登出鉴权失败。

### 3. Stage 1：外围检查裁剪、CI 收敛、两级自动合入与迁移序列

#### 3.1 裁剪范围与保留边界（约 8,000 行外围脚本剥离）

| 类别 | 明确删除 | 保留并升级 |
| :--- | :--- | :--- |
| **GitHub Workflows** | `comment-quality-gate.yml`、`commitlint.yml`、`localize-dependabot.yml`、`pr-agent.yml`、`scheduled-quality.yml`（5 个；提交信息规范回归 `AGENTS.md` 约定，PR 自动评审与 Dependabot 本地化不再维护） | `ci.yml`、`docker.yml`、`security.yml`、`deploy.yml`（4 个） |
| **重复注释检查与 LLM 门禁** | `CommentGuardrailsTest.java`、`eslint-plugin-comment-guard.mjs`、`tools/comment-audit-baseline.mjs`、`tools/check-issue-refs.mjs`、`tools/audit-tests-llm.mjs` + rubric、全部 `.github/scripts/`（含冗余的 `check-gate-integrity.mjs`）、`commitlint.config.cjs`、`.pr_agent.toml`、全部注释/红队/豁免 `.guardrails/` 夹具、`javaparser-core` 与 `eslint-plugin-jsdoc` 依赖 | 注释规范退回 `AGENTS.md` 工程约定；由目录前缀 `.github/CODEOWNERS` + Ruleset 保护全部核心测试、元测试与门禁配置，替代独立防删测脚本 |
| **变异与覆盖率门禁** | `.guardrails/mutation-baseline.json`（40 模块棘轮）、`tools/collect-test-metrics.mjs` 及单测、`ci.yml` 与 `frontend/package.json` 硬编码 95% 覆盖脚本（`tableDensity.ts` 与 `style-guard`）；将原 Tier-1 中高耗时且已有完备单测/`*IT` 覆盖的 `JwtUtils`/`websocket/**`/`http.ts` 与纯展示工具移出变异清单 | 保留 `.guardrails/mutation-policy.json` 既有 `tier1` + `tier1Floor: 70` 结构（统一存仓库相对路径，删 `tier2`/`tier3`），聚焦 7 个秒级核心目标（Stage 1 先挂 3 项，Stage 2 扩至 6 项，Stage 3 扩至全部 7 项），每次 CI 对对应端全部 `tier1` 目标执行 `--mode enforce`（消除仅改单测削弱断言的 diff 短路盲区）；修补后的 `tools/check-diff-coverage.mjs` |
| **重叠离线 QA 脚本** | 与 `*IT`/E2E 重叠的 11 个离线脚本（含 `tools/acceptance.mjs`、`tools/qa_env.py` 及 9 个手工回归脚本） | 不可替代工具：`sync-api-contract.mjs`、`check-diff-coverage.mjs`、`run-incremental-mutation.mjs`、`main_flow_browser.mjs`（去除 `--config`/`qa_env.py` 依赖）、`skeleton_check.mjs`、`screenshots.*`、`gen_data_model.py`、`tools/load/*` |

#### 3.2 收敛后的 4 个工作流、4 项必需检查与统一本地入口

* **4 个工作流与必需检查**（均锁定来源 `integration_id = 15368`，即 GitHub Actions）：
  1. `ci.yml`（必需检查 `backend`、`frontend`）：删除 `cross-stack-quality` Job、注释基线、`--baseline`、指标聚合、内联 95% 覆盖脚本以及 `.github/scripts` 测试步骤，将 `jscpd` 跨端查重并入 `frontend`；变异门禁固定 `--mode enforce`（按 `tier1Floor: 70` 判定，对对应端全部 `tier1` 目标执行）；保持 `permissions: contents: read`，在 `frontend` Job 尾部直接读取 `.github/CODEOWNERS` 匹配当前 PR 变更文件并将中文控制面摘要写入 `$GITHUB_STEP_SUMMARY`。
  2. `docker.yml`（必需检查 `compose-build-and-smoke`）：运行态前置短路 + 共享 Buildx 缓存 + 独立栈浏览器 E2E + 接管后端/前端镜像 Trivy CRITICAL/HIGH（忽略未修复项，控制台阻断不上传 SARIF，保持 `permissions: contents: read`）扫描。
  3. `security.yml`（必需检查 `Trivy FS Scan`，加 `push`/周巡 `CodeQL`）：将 `Trivy FS Scan` 正式纳入 Ruleset 必需检查。
  4. `deploy.yml`：`push` 自动构建推送不可变 SHA 镜像 + `workflow_dispatch` 人工触发并经 `production` 审批部署与配套回滚。
* **根目录 2 档跨平台本地校验入口**：根 `package.json` 新增 `check:l1`（免 Docker 快速校验）、`check:l2`（含 Docker `*IT`、覆盖率、核心变异与编排检查的全量校验）及 `sync:api`，由 `tools/run-check.mjs` 驱动（兼容 Windows PowerShell 与 Linux，遇子命令失败立即中止）。

#### 3.3 目录前缀 Tier A 控制面、Ruleset 策略与无死锁 5 步切换

* **`.github/CODEOWNERS` 目录前缀策略**：采用 37 条根锚定路径规则（完整全文见 [Stage 1 #23](#stage-1外围检查裁剪ci-收敛与两级自动合入)），覆盖 4 类 Tier A 控制面并完整保留既有活跃门禁路径：① 安全、错误信封与配置（`security/**`、`config/**`、`common/GlobalExceptionHandler.java`、`consult/ws/**`、`src/main/resources/**`、`backend/config/**`（存放 Checkstyle 配置）、`backend/lombok.config`、`backend/Dockerfile`、`frontend/index.html`、`frontend/src/api/http.ts`）；② 契约与表结构（`contracts/openapi.json`、`sql/**`）；③ 核心测试、前端元测试与门禁构建（`arch/**`、`contract/**`、`it/**`、`test/.../security/**`、`frontend/tests/meta/**`、`frontend/tests/mutation-policy.test.mjs`、`frontend/tests/payment-ticket.browser.mjs`、`.github/**`、`.guardrails/**`、`.trivy*`、`/.jscpd.json`、`pom.xml`、根/前端 `package*.json`、`tools/**`、`frontend/tools/**`、`eslint.config.js`、`vite.config.ts`、`stryker.config.mjs`、`knip.json`、`tsconfig*.json`）；④ 编排与部署（`compose.yaml`、`deploy/**`）。
* **`main` Repository Ruleset 关键参数**：`enforcement: active`，`bypass_actors: []`（因 `@chake111` 不能自批本人发起的 Tier A PR，日常 Tier A 变更统一由 `yuzhua-ai-bot` 发起、由 `@chake111` 审批；紧急故障处理见 [Risks & Mitigations](#risks--mitigations)），禁止强推与删分支；PR 规则设为 `required_approving_review_count: 0`、`require_code_owner_review: true`、`dismiss_stale_reviews_on_push: true`；状态检查设为 `strict_required_status_checks_policy: true`，锁定 4 项必需检查（`backend`、`frontend`、`compose-build-and-smoke`、`Trivy FS Scan`，均绑定 `integration_id: 15368`）；仓库开启 `allow_auto_merge=true`、`allow_squash_merge=true`、`delete_branch_on_merge=true`。
* **基于 `@chake111` 实测线上状态的无死锁 5 步切换顺序**（必须严格按序执行）：
  1. `@chake111` 先从旧版 Branch Protection 的 `required_status_checks.contexts` 摘除 `LLM Comment Gate Verdict`，并先以 `enforcement: evaluate` 创建 `main-two-tier-automerge` Ruleset（待第 3 步确认 4 项必需检查在 Stage 1 PR 上均真实产出同名绿灯且 `Trivy FS Scan` 无阻断性漏洞后再切为 `active`）。
  2. `@chake111` 开启仓库 `allow_auto_merge=true` 与 `delete_branch_on_merge=true`，为既有 `production` 环境配置 `reviewers: [@chake111]`、设为 `prevent_self_review=false`（允许单人维护者审批由本人触发的部署）并将 `can_admins_bypass` 设为 `false`。
  3. `yuzhua-ai-bot` 提交 Stage 1 PR（裁剪冗余脚本/工作流、重写 `CODEOWNERS`、收敛 `ci.yml`、同步 `README.md`/`AGENTS.md`/技能文档），确认 4 项必需检查全绿并由 `@chake111` 审批合入 `main`；随后将 Ruleset 切为 `enforcement: active`。
  4. Stage 1 PR 合入后，`@chake111` 删除旧版 Branch Protection，解除旧版 `required_approving_review_count=1` 对 Tier B 自动合入的覆盖。
  5. 执行双路径冒烟验证：用 `yuzhua-ai-bot` 提 1 个仅改 `docs/**`（落在 `deploy.yml` `paths-ignore` 内）的文档微调 PR 开启 Auto-Merge 验证免审批自动合入；再提 1 个触及 `CODEOWNERS` 文件的验证 PR 确认阻断等待 `@chake111` 审批后直接关闭。

### 4. Stage 2：高信号契约修复、7 处 `PATCH` 与纯规则 `Policy` 抽离

#### 4.1 契约元数据、写参数校验修复与 7 处写接口直接切至 `PATCH`

* **OpenAPI 元数据与查询扁平化**：原 8 个查询参数 DTO 经按端拆分后共 **10 个**全部标注 `@ParameterObject`，重生成 `frontend/src/api/schema.d.ts` 后直接在 `frontend/src/api/types.ts` 中移除不再需要的 `FlattenQuery`；全部 21 个 `@RestController`（20 个既有 + Stage 0 新增 `ConsultWsTicketController`）类级声明 `produces = MediaType.APPLICATION_JSON_VALUE`（`UploadController` 声明 `consumes = MediaType.MULTIPART_FORM_DATA_VALUE`）；全部操作补齐确定性显式 `operationId`（格式 `<scope><Resource><Action>`，`OpenApiContractTest` 断言唯一且不含 `_\d+$` 自动编号后缀）。
* **7 个 `@RequestParam` 写接口直接切为 `@PatchMapping` + `@Valid @RequestBody`**：
  * `WebMvcConfig` CORS `allowedMethods` 加入 `PATCH`，前端 `frontend/src/api/{types,http}.ts` 在 `HttpMethod` 增补 `'patch'` 并导出 `patch()`。
  * 按枚举语义定义 4 个强类型请求体 DTO（`EnableStatusUpdateForm`、`NoticeStatusUpdateForm`、`ConsultModerateForm`、`MessageHiddenForm`）；前端调用仅需更新 `frontend/src/api/admin.ts`（导出函数签名不变，后台视图零改动）。
  * `OpenApiContractTest` 新增静态断言：禁止任何 `POST`/`PUT`/`PATCH`/`DELETE` 操作将业务写字段放在 `query` 参数中。
* **清理废弃端点、VO 投影安全收敛与 `OpenApiConfig`**：
  * 删除恒抛 403 的 `DELETE /admin/record/{id}` 与旧脚本专属 `POST /admin/consult/{id}/read`；同步清理 [ADR-0001](../adr/0001-consult-decoupled-from-appointment.md) 残留的 `AppointmentVo.sessionId` 及 `AppointmentService.loadVoLookup` 中的 `sessionIds` 查询块与 `ConsultSessionMapper` 死依赖。
  * 拆分跨端查询 DTO：`ClientConsultQuery`（供用户端及医生端 `GET /admin/consult/sessions`）vs `AdminConsultQuery`（仅供管理员 `GET /admin/consult/page`）；`ClientDoctorQuery` vs `AdminDoctorQuery`；`DepartmentController.list` 维持调用 `listEnabled()` 并修正 `@Operation` 摘要。
  * 新增不含 `token` 的 `AdminProfileVo` 承接 `GET /admin/auth/profile`（保留 `real_name` 与 `role` 的 `@Nullable` 声明以匹配数据库定义、`AdminUserServiceTest` 与前端 `createSession<LoginVo>` 的 `Partial<LoginVo>` 约束）；仅对实际含 `@Nullable` 字段的 14 个 VO 按「全查询投影（含 `.select(...)`）与新建后 `toVo()` 路径恒定非空」原则收敛非空标注，避免触发 NullAway 编译报错或局部投影运行期 NPE。
  * `OpenApiConfig` 保留既有编译期受检的 15 项 `CODED_ENUMS` 列表与 `registerWsFrames()`（避免将 WS 帧注册拆分出独立 `GlobalOpenApiCustomizer` Bean 引起 `ARCH-07` 循环依赖与 Bean 顺序风险），仅移除异常吞没 `catch (Exception ignored)` 改为抛出 `IllegalStateException`。

#### 4.2 纯规则 `Policy` 抽离与聚合查询解耦

1. **保留 `ServiceImpl` 与既有 `ARCH-02`**：维持 [ADR-0013](../adr/0013-code-quality-types-and-architecture-guardrails.md) 边界与 `DoctorScheduleService.saveBatch`，不对常规 11 个 Service 做无用户价值的批量重写，不引入与现有跨领域写入冲突的额外 ArchUnit 规则。
2. **解除 `SysUserService` 向上依赖**：新建 `AdminUserDetailQuery` 承接 `GET /admin/user/{id}` 跨表聚合详情，移除 `SysUserService` 对 `PetService` 与 `AppointmentService` 的构造依赖，并在既有 `AdminUserController` 中并列注入 `SysUserService` 与 `AdminUserDetailQuery`（不新增多余的第 21 个 Controller）。
3. **从 3 个高复杂度 Service 抽离零框架纯 `Policy` 类**：在新建包 `com.yuzhua.domain.policy`（附 `@NullMarked` `package-info.java`）中建立 `AppointmentPolicy`、`ConsultPolicy`、`SchedulePolicy`，将状态转换、时间窗口、权限与输入边界规则抽为无 Spring/MyBatis 依赖的纯方法，由原 Service 委托调用（保留 `AppointmentService` 中 `noRollbackFor = VisitOverdueException.class` 的同事务不变量）；将 3 个纯 `Policy` 加入 `.guardrails/mutation-policy.json` 的 `java.tier1`，连同 `AuthInterceptor` 构成后端 4 个强制变异目标。

### 5. Stage 3：前端热点拆分、目录收敛与构建期首屏自动边界

#### 5.1 热点视图拆分与 `src/utils/` 目录收敛

* **大视图纯逻辑抽离**：
  * 从 `OrderDetail.vue` 拆出纯函数模块 `frontend/src/domain/appointmentViewState.ts`，集中推导状态标签与取消/支付/评价/病历按钮资格，消除魔数 `0..4`，并纳入 `.guardrails/mutation-policy.json` 的 `ts.tier1`（与 `paymentDeadline.ts`、`consultPanelState.ts` 组成前端 3 个核心变异目标）。
  * 从 `DoctorDetail.vue` 与 `Booking.vue` 抽出共用 composable `frontend/src/composables/useDoctorSchedules.ts`，薄封装既有 `schedule.ts` 的分组函数与 `format.ts` 的 `slotEnded`（统一 60s `nowTick` 与可约判定，接收可选 `doctorStatus` 参数兼容 `Booking.vue` 校验医生在诊状态）；删除 `utils/format.ts` 重复的 `canPay()`。
* **`src/utils/` 合理拆解（不制造 `stores -> api -> http -> stores` 跨层环）**：
  * 仅将 7 个纯业务域模块迁入 `src/domain/`（叠加新建 `appointmentViewState.ts` 共 8 个），将 1 个实时连接模块迁入 `src/realtime/`（`consultSocket.ts`）；**其余 14 个非 Pinia Store 工具模块（含 `toast.ts`、`messageBox.ts`、`imageViewer.ts`、`routeProgress.ts`）保留在 `src/utils/`**，避免 `http.ts` 引用 `toast.ts` 形成跨层循环并保持 `eslint.config.js` 的 `MSGBOX_PATH` 规则稳定。
  * 清除 `consultPanelState.ts`、`scheduleFormRules.ts` 的弱类型镜像接口，统一通过 `import type` 从 `frontend/src/api/types.ts`（基于 `schema.d.ts` 派生）导入强类型；`dict.ts` 将 12 个存在后端 `CodedEnum` 的映射表绑定 `Schema<'...'>` 编译期穷举，其余 6 个无后端枚举的表保留前端字面量联合类型。
* **CI、覆盖率与 ESLint 依赖边界同步**：同步更新 `tools/check-diff-coverage.mjs` 目标路径正则、`.github/workflows/ci.yml` 与 `frontend/package.json` 的 `--test-coverage-include`（保留 `src/stores/**/*.ts` 并追加 `src/{domain,realtime,composables}/**/*.ts`）；在 `frontend/eslint.config.js` 为新建的 `src/domain/**/*.ts` 与 `src/realtime/**/*.ts` 补齐禁止反向依赖视图/组件/跨端 API 的导入规则。

#### 5.2 构建期 Rollup `generateBundle` 无损守住首屏边界

* 删除 `frontend/eslint.config.js` 中 4 份手工维护的 `ENTRY_*` 文件列表（保留 `BASE_PATHS` 全站通用禁导路径表、跨端隔离与 `MSGBOX_PATH` 规则），不自建自定义 UI 原语，也不新增独立 Vite 插件文件。
* 抽出约 30 行纯函数模块 `frontend/tools/entry-boundary-check.mjs`（导出 `assertNoForbiddenEntryModules(bundle)`），直接挂入既有 `frontend/vite.config.ts` 的 `elementPlusLayer()` 插件 `generateBundle` 钩子：在 `unplugin-vue-components` 完成解析且 Rollup 持有无损模块图谱的构建末期，从 `chunk.isEntry` 递归遍历静态 `chunk.imports` 闭包，断言 `Object.keys(chunk.modules)` 不命中 `element-plus`、`@element-plus/icons-vue` 或 `echarts`。该机制既避免扫描 CSS 文本误报首屏合法覆盖表 `entry-el.css`（含 `@layer element-plus`），也避免在无 `manualChunks` 时漏检被内联进主入口 JS 的组件或图标；`frontend/tools/bundle-budget.mjs` 专司体积（`<= 85 KB gz` 等）与 `.gz` 校验，并在 `bundle-budget.test.mjs` 补齐模拟 Rollup `OutputBundle` 负例测试。

---

## Alternatives Considered

### Alternative A：引入 Clean Architecture / Hexagonal / DDD 全仓一用例一类重写

* **Pros**：理论上可将业务规则、持久层与框架细节完全解耦，模块边界文档化程度高。
* **Cons**：本仓后端仅 13 个 Service、13 张表，现有 `Controller -> Service -> Mapper` 2 跳即可读通。引入多层 UseCase / Port / Adapter / Domain Entity 与映射层，会把后端 175 个文件膨胀到 350+ 个，拉长单人排错路径、挤占 AI 上下文窗口，对常规 200 行以内的 CRUD 模块收益极低。
* **Reason for Rejection**：仅对 3 个高复杂度 Service 抽离零框架纯 `Policy` 类服务可测性与核心变异测试，常规 CRUD Service 保留现有简单分层。

### Alternative B：在 Stage 2 去 `ServiceImpl`、全量 CQRS 拆分或执行 10 包垂直包级私有重构

* **Pros**：前者试图靠编译器阻断通用 CRUD 并拆清读写类，后者试图靠 Java 包级私有阻断跨模块表访问。
* **Cons**：源码静态核查表明，全量包级私有会在 13 Service 单体上衍生 25–30 个单实现 `*ReadPort` 与删前 SPI，与拒绝 Alternative A 时确立的「避免引入大量单实现薄壳接口与文件膨胀」原则相悖，且引入 JDK 25 非 `public` Mapper 代理不确定性；即便是轻一档的「去 `ServiceImpl` + 3 大类拆为 9 类 Command/Query/Policy + ArchUnit 跨领域写隔离」，也会推翻 [ADR-0013](../adr/0013-code-quality-types-and-architecture-guardrails.md) 删去仅 43 行稳定 `ARCH-02`，迫使替换 `DoctorScheduleService.saveBatch`、改写 11 个 Service 与 18 个测试文件，并与 4 处既有合法跨领域 Mapper 写入（预约占/释排班、更新医生接诊数/评价统计/在线态）正面冲突，反而膨胀出跨 Service 封装面。
* **Reason for Rejection**：采取最小高收益切分——保留 `ServiceImpl` 与 `ARCH-02`，仅抽离 3 个零框架纯 `Policy` 与 `AdminUserDetailQuery`（注入既有 `AdminUserController`）。

### Alternative C：保留现有 11,000+ 行外围检查脚本（三模型 LLM 注释评审 + 三套重复注释检查 + 40 模块变异棘轮）

* **Pros**：保留既有脚本投入，继续维持历史注释校验与 40 模块变异基线追踪。
* **Cons**：外围脚本代码量接近业务本体，却漏掉了 `@PublicEndpoint` 写绕过、反射镜像权限测试、新增文件零覆盖跳过、6 个核心 Service 全在非阻断 Tier-2 等真实缺陷；旧版 Branch Protection 绑定 `LLM Comment Gate Verdict` 也使每次 PR 受外部模型可用性牵制。
* **Reason for Rejection**：剥离约 8,000 行重复注释与冗余离线脚本，将验证预算聚焦到权限基准表、10/10 进程内负例夹具、真实 MySQL `*IT` 与仅面向 7 个核心目标的 `tier1` 强制变异门禁。

### Alternative D：开放 AI 代理无差别自动合入任意 PR，或保持合入 `main` 即自动排队部署线上

* **Pros**：研发流转阻力最小，连安全/契约改动与线上发布均无需人工介入。
* **Cons**：若代理修改门禁、权限或契约也能自动合入，门禁失败时存在放宽规则绕过检查的风险；若 `push` 到 `main` 自动触发绑定 `environment: production` 的 `deploy` 并加 `concurrency` 锁，在多 PR 连续自动合入时会立即触发待审批队头阻塞与中间提交被覆盖，且容易在手工执行数据库迁移前误触发发布。
* **Reason for Rejection**：采用「两级自动合入 + 解耦式人工触发发布」——Tier A 由 `CODEOWNERS` 强制 `@chake111` 审批，Tier B 全绿自动合入 `main`；`push` 仅自动构建推送不可变 SHA 镜像，生产发布由维护者以 `workflow_dispatch` 触发并经 `production` 环境审批与配套回滚。

### Alternative E：在 Stage 2 修完契约缺陷后放弃全量 REST 与 `ProblemDetail` 改版，或将其与 Stage 0–3 捆绑在同一文档实施

* **Pros**：前者省去全部路径与错误体改版成本；后者试图在单一设计中一次性规划完所有端点改版。
* **Cons**：本项目无外部第三方老客户端且承担求职与外部技术审阅定位，长期保留 HTTP 200 自定义信封与单复数混用会影响接口规范度；但若将全量路径迁移与 Stage 0–3 控制面重建捆绑在同一文档，既会制造跨阶段返工，也会在控制面尚未稳定前过早固化大量路径与错误码细节。
* **Reason for Rejection**：分期解耦——本期 Stage 0/2 直接将新建与改造接口落至终态（单一复数 `ws-tickets` 与 7 处 `PATCH`），全量剩余路径复数化与单 PR 切换 RFC 9457 `ProblemDetail` 拆为紧随 Stage 3 的独立后续 RFC 执行，并预登记源码交接清单。

### Alternative F：在 Stage 3 自建 `UiButton`/`UiInput`/`UiField` 原语、新建独立 Vite 插件，或在 `bundle-budget.mjs` 扫描产物文本/manifest 拦截 `element-plus`

* **Pros**：自建原语可替换少量手写 `.el-*` 样式 DOM；构建后扫描 `dist/` 看似不改动 Vite 配置。
* **Cons**：源码核查表明静态打入首屏的 `.el-*` 样式很少且 `entry-el.css` 仍需保留，自建原语收益低；而在构建后扫描 `dist/` 与 `manifest.json` 存在双向失灵——`entry-el.css` 合法包含 `@layer element-plus` 会导致文本扫描必误报，且无 `manualChunks` 时 `unplugin-vue-components` 自动解析的组件与图标直接内联进 `assets/index-*.js`，不会出现在 `manifest.json` `imports` 中导致漏检。
* **Reason for Rejection**：取消自建 UI 原语与独立插件文件，直接在既有 `vite.config.ts` 的 `elementPlusLayer()` 插件中加 3 行接入 `entry-boundary-check.mjs` 的 Rollup `generateBundle` 无损模块图检查，`bundle-budget.mjs` 保持体积与 `.gz` 校验职责。

### Alternative G：在 Java 侧实现 `RateLimitFilter`、容器内层反代限流、上传内存计数或 WS 5 秒账号状态缓存

* **Pros**：限流与配额逻辑看似可随应用镜像或容器 Nginx 一起交付。
* **Cons**：Java Filter 无法避免双层反代下 `getRemoteAddr()` 恒为容器网桥 IP 的自拒绝问题且污染测试；容器 Nginx 位于仓外宿主机 HTTPS 反代之后，配置 `limit_req_zone` 需猜测易变的 Docker 网桥 CIDR、拆裂独立 `location` 易丢 `client_max_body_size 30m` 与撞 E2E/k6 单 IP 突发，且会在 Stage 0–3 制造 `429` 真实状态码与其他 4xx HTTP 200 的状态码分裂；上传内存 `AtomicLong` 在外部清盘后至进程重启前会发生计数漂移；WS 5 秒缓存短于 30s 静默心跳时在静默心跳场景必然未命中且与 `ConsultWebSocketIT` 立即停用断开断言冲突。
* **Reason for Rejection**：客户端真实 IP 限流归位至宿主机外层 Nginx（在 `docs/部署步骤.md` 补推荐配置）；上传改用 JDK `Files.getFileStore().getUsableSpace()` 实时校验可用磁盘空间；WS 改用 `Propagation.NOT_SUPPORTED` + 同步入站去重实现零缓存低开销。

### Alternative H：保留或新建独立外围校验工具（`redteam-gate-drill.mjs`、`check-gate-integrity.mjs`、PR 评论摘要机器人）

* **Pros**：提供命令行一键故障注入报告，并在 PR 评论区发布摘要。
* **Cons**：基于 `git worktree` 打补丁的演练脚本在重构期间易因上下文变动导致补丁失败且与进程内负例单测重叠；在目录前缀 `CODEOWNERS` + Ruleset 保护全部核心测试、元测试与门禁目录后，`check-gate-integrity.mjs` 属重复防线；PR 评论脚本迫使 `ci.yml` 从只读 `contents: read` 提权至 `pull-requests: write`，带来 fork PR 失败与权限扩大。
* **Reason for Rejection**：全部移除，改为进程内确定性负例单测 + 目录前缀 `CODEOWNERS` + `ci.yml` 只读写入 `$GITHUB_STEP_SUMMARY`。

### Alternative I：将 WebSocket 30s 一次性票据存入 MySQL 独立表而非单机内存

* **Pros**：理论上可跨多实例共享票据状态。
* **Cons**：系统为单机 Docker Compose 单体、无 Redis，且 `ConsultSocketRegistry` 本身位于单 JVM 内存；将 30s 随机数落盘 MySQL 会增加建表迁移、重连写放大与定时清表开销，却无多机收益。
* **Reason for Rejection**：采用有界单机内存 `WsTicketStore`（`ConcurrentHashMap` + `remove()` 原子消费 + 惰性清理 + 注入 `Clock`，无后台线程），进程重启时前端重连重新换票即可。

---

## Non-Functional Requirements

### Security & Privacy

* **默认拒绝（Fail-Closed）鉴权**：拦截路径覆盖 `/**`（仅显式排除框架、健康、内网指标、上传静态目录、Swagger 与 WS 握手路径），运行期与 `ARCH-06` 均阻断未授权匿名写操作，非标准前缀对已登录身份同样默认拒绝；全站端点权限由受 Tier A `CODEOWNERS` 保护的 `EndpointAuthMatrixTest` 校验。
* **消除令牌落盘泄露**：WebSocket 握手停止在 URL 查询串或握手头传输 7 天主 JWT，改用 `POST /common/consult/ws-tickets` 签发的 30s 一次性随机票据，恢复容器 Nginx `/api/ws/` 正常日志。
* **输入与存储安全边界**：禁止写操作通过 `@RequestParam` 绕过 `@Valid @RequestBody`；单图与多图上传 URL 分别按严格前缀与非法字符集校验；`FileStorageService` 写入前校验文件系统可用空间（默认保留 `>= 512 MB`）防止单机磁盘耗尽；`security.yml` 的 `Trivy FS Scan` 与 `docker.yml` 镜像 Trivy 扫描均作为阻断检查。
* **权限隔离与防门禁绕过**：`yuzhua-ai-bot` 仅持普通写权限、不可绕过 Ruleset；目录前缀 `CODEOWNERS` 保护全部安全、契约、SQL、核心测试、前端元测试与构建部署路径，`strict_required_status_checks_policy=true` 与 `dismiss_stale_reviews_on_push=true` 分别防竞态合入与审批后篡改；`ci.yml` 与 `docker.yml` 全程保持 `permissions: contents: read`。

### Performance & Latency

* **数据库连接池保护**：WS 出站守卫不新开数据库事务（不引入账号缓存过期窗口，每次帧校验与投递实时查库），消除 `PING` 与 `CHAT` 同步入站重复查库；`unreadPeerIdsForUpdate` 限制单批最多锁 500 行；`DoctorService.remove` 采用已停诊前置校验，不在高频抢号路径增加 `doctor` 行锁。
* **前端弱网首屏预算**：维持首屏静态资源 `<= 85 KB gz` 硬性上限，构建期通过 Rollup `generateBundle` 无损拦截入口依赖泄露 `element-plus`、`@element-plus/icons-vue` 与 `echarts`。
* **CI 与本地验证耗时预算**：变异门禁聚焦 7 个核心目标（6 个零外部依赖纯逻辑模块 + 毫秒级纯单测覆盖的 `AuthInterceptor`），目标耗时控制在秒级至数十秒级；`docker.yml` 对非运行态 PR 前置短路并共享 Buildx 缓存；根目录 `check:l1`（免 Docker）支持高频回归，`check:l2` 用于合并前把关。

### Scalability & Single-Node Limits

系统当前明确按单机容器化单体设计，以下硬边界与水平扩展触发条件作为架构基线固定：

* **内存态单机上限**：`WsTicketStore` 硬上限为 `10,000` 个活跃未消费票据（满载约 2 MB 堆内存，超限拒绝签发）；`ConsultSocketRegistry` 仅维护单 JVM 在线 WebSocket 会话。
* **本地文件存储边界**：`/app/uploads` 挂载单宿主机本地卷，受宿主机单盘容量与 `yuzhua.upload.min-free-bytes`（默认 `512 MB`）约束。
* **单批处理与数据库边界**：`ConsultService.unreadPeerIdsForUpdate` 单批锁定上限 `500` 行；全部业务流量与 `scheduler_lease` 定时防重入锁共享单实例 `mysql:8.4`（HikariCP 默认池上限 `20`）。
* **水平扩展触发条件**：若未来从单家宠物医院演进为多实例水平扩展，需同步将 `WsTicketStore` 与 `ConsultSocketRegistry` 迁至共享中间件（如 Redis Pub/Sub），并将 `/app/uploads` 迁至对象存储。

### Rollout & Rollback

* **分阶段独立交付**：4 个阶段（Stage 0 → Stage 1 → Stage 2 → Stage 3）均按独立 PR 落地，每个 PR 通过对应阶段验证门禁且可独立运行。
* **数据库迁移先于代码上线**：Stage 0 的 `medical_record` 唯一索引迁移须在生产库先跑前置查重 SQL 并完成迁移，再经 `workflow_dispatch` 发布新镜像。
* **GitHub 治理无死锁切换**：Stage 1 严格按 [Technical Plan §3.3](#33-目录前缀-tier-a-控制面ruleset-策略与无死锁-5-步切换) 的 5 步顺序执行；异常时由 `@chake111` 将 Ruleset 临时切回 `evaluate` 或调回 `required_approving_review_count=1` 恢复全人工审批。
* **受控发布与配套回滚**：`push` 自动构建推送不可变 SHA 镜像，维护者按需通过 `workflow_dispatch` 触发并审批 `production` 部署；冒烟通过后同步记录 `.last-good-release` 与 `.last-good-compose.yaml`，切换后失败自动配套回滚二者并复核健康探针。

---

## Risks & Mitigations

1. **数据库唯一索引迁移与镜像回滚不对称**：若 Stage 0 先对生产库执行 `ADD UNIQUE KEY uk_medical_record_appointment` 后新镜像回滚至旧镜像，旧镜像写入逻辑虽仍兼容唯一约束，但若存量库含重复数据（含 `deleted = 1` 软删行）会中断迁移。
   * **缓解**：迁移脚本内置全表前置查重 SQL（覆盖 `deleted = 1`）与存量重复归档清理步骤；唯一索引属于向后兼容的结构加固，无需随应用镜像回滚撤销，同时在迁移脚本注释保留显式回滚 DDL 供极端情况使用。
2. **宿主机 `compose.yaml` 漂移与镜像清理误删回滚基线**：参数化镜像依赖宿主机 `compose.yaml` 同步更新，若远端定时 `docker image prune` 删掉 `.last-good-release` 指向的本地旧镜像，GHCR 不可达时回滚可能失败；若仅回滚镜像标签而不回滚新 `compose.yaml` 也可能引发二次启动失败。
   * **缓解**：`deploy` Job 检出目标 SHA 的 `compose.yaml` 同步至宿主机，冒烟通过后同步原子更新 `.last-good-release` 与 `.last-good-compose.yaml`，失败时配套回滚二者；将 `docker logout ghcr.io` 延后至回滚结束之后，确保可从 GHCR 拉回旧 SHA 镜像。
3. **单 JVM 重启清空内存 `WsTicketStore` 与 `ConsultSocketRegistry`**：容器滚动更新或异常重启时，未消费的 30s 票据与在线 WS 连接会清空。
   * **缓解**：票据生命周期仅 30s 且为一次性消费，`consultSocket.ts` 在连接断开或握手失败（非业务 401/403 且非 `CloseEvent 1008`）时按指数退避自动重新申请票据建连。
4. **Tier A `CODEOWNERS` 漏锁与 Tier B 自动合入爆炸半径**：开启 `required_approving_review_count=0` 后，未纳入 `CODEOWNERS` 的路径可免人工审批合入，若某门禁配置或安全边界文件遗漏，可能出现绕过审批风险。
   * **缓解**：Stage 1 `#23` 逐行核对现行 `.github/CODEOWNERS` 补齐全部活跃门禁与前端元测试路径，并由 4 项必需检查（含 `EndpointAuthMatrixTest`、10/10 ArchUnit 负例、`tier1` 强制变异与独立栈 E2E）持续校验常规 Tier B 实现。
5. **`bypass_actors: []` 下 `yuzhua-ai-bot` 单点与紧急修复降级**：`CODEOWNERS` 唯一拥有者 `@chake111` 无法自批本人发起的 Tier A PR，若 `yuzhua-ai-bot` 凭证异常或遇线上紧急安全修复，直接人工提 PR 会被自审规则阻断。
   * **缓解**：日常 Tier A PR 统一经 `yuzhua-ai-bot` 发起；遇 bot 故障或线上紧急修复时，仓库管理员 `@chake111` 可在 GitHub 设置中临时将 Ruleset 切至 `evaluate` 模式完成合入后立即恢复 `active`。
6. **Stage 1 切换锁仓或 `Trivy FS Scan` 意外失败阻断**：在 4 项必需检查尚未真实产出同名绿灯前即启用 `active` Ruleset，可能令 PR 无法合入。
   * **缓解**：Stage 1 Step 1 先以 `enforcement: evaluate` 创建 Ruleset，待 Stage 1 PR 上 4 项检查全部真实绿灯通过并合入后再切为 `active`。
7. **GHA 10 GB 缓存配额驱逐**：`docker.yml` 与 `deploy.yml` 共享仓库 10 GB GHA 缓存配额，频繁推送可能触发早期缓存驱逐。
   * **缓解**：`docker.yml` 与 `deploy.yml` 统一复用 `scope=yuzhua-backend` 与 `scope=yuzhua-web`（避免存 4 份缓存），且非运行态 PR 前置短路不触发 Buildx 写缓存；缓存失效仅回退为冷构建耗时，不影响正确性。

---

## Additional Resources

* 仓库工程约束入口：[AGENTS.md](../../AGENTS.md)、[backend/AGENTS.md](../../backend/AGENTS.md)、[frontend/AGENTS.md](../../frontend/AGENTS.md)、[deploy/AGENTS.md](../../deploy/AGENTS.md)
* 既有架构决策与演进记录：[docs/adr/](../adr/)（重点：[ADR-0001](../adr/0001-consult-decoupled-from-appointment.md)、[ADR-0004](../adr/0004-medical-record-lock-not-unique-key.md)、[ADR-0011](../adr/0011-scheduler-db-lease.md)、[ADR-0012](../adr/0012-frontend-cold-start-and-asset-delivery.md)、[ADR-0013](../adr/0013-code-quality-types-and-architecture-guardrails.md)）、[工程规范与门禁说明.md](../工程规范与门禁说明.md)、[部署步骤.md](../部署步骤.md)、[数据模型.md](../数据模型.md)、[接口文档.md](../接口文档.md)
* 契约与核心门禁基线：[contracts/openapi.json](../../contracts/openapi.json)、[sql/01_schema.sql](../../sql/01_schema.sql)、[ArchitectureRulesTest.java](../../backend/src/test/java/com/yuzhua/arch/ArchitectureRulesTest.java)、[OpenApiContractTest.java](../../backend/src/test/java/com/yuzhua/contract/OpenApiContractTest.java)

---

## Future Improvements

* **独立后续 RFC：基于改造前基线（79 路径 / 92 操作）的剩余复数 REST 与 RFC 9457 `ProblemDetail` 迁移（`docs/designs/rest-and-problem-detail-migration.md`，紧随 Stage 3 启动）**：
  * 在 Stage 0–3 控制面与两级自动合入稳定后独立推进：先按业务域分 Wave 将剩余单数 `/page`/`/list`、嵌套反向的病历端点与缺少 `/sessions` 的问诊端点统一为标准复数 REST（不引入双模响应信封兼容中间件，并保留现有公告详情查询计数方式，不拆为违反 `ARCH-06` 的匿名写接口），最后以单独一个 PR 全站移除 `ApiResult`/`Result`/`OptionalResult`/`EmptyResult` 切至 Spring 原生 RFC 9457 `ProblemDetail`（真实 4xx/5xx 状态码 + 独立 Grafana `status=~"4.."` 观测曲线，前端删除 `UnwrapApiResult` 与兼容 SpringDoc `*/*` 媒体类型的 `JsonLikeContent` 历史补丁）。
  * **预登记交接必改清单**（已由源码审计核实，后续 RFC 须逐项覆盖）：① 补齐全量剩余操作逐条路径映射表与全站 `BizException` 到 `ErrorCode` + HTTP `400/409/422` 映射表；② 按需构建保留脚本路径对账工具（如 `tools/check-script-endpoints.mjs`，仅扫描真实含后端 REST 路径的保留脚本）；③ 逐 Wave 同步更新 `frontend/tests/payment-ticket.browser.mjs` 与 `tools/main_flow_browser.mjs`；④ `ProblemDetail` PR 同步更新 `frontend/index.html` 内联首屏预拉脚本（移除旧响应信封解包）与 `OpenApiConfig.java`（移除 `OptionalResult`/`Result`/`EmptyResult` 专属分支）；⑤ 在 `tools/load/booking-race.js` 配置 k6 `http.setResponseCallback` 兼容 `409 Conflict` 保持压测错误率基线口径；⑥ 病历 404 凭 `ProblemDetail.code` 明确区分「未建病历」与「预约不存在」。
* **Stage 1 上线后通过 Tier B 自动合入 PR 消化的低优先级业务微优化**：`MyOrders.vue` 增加独立 `missed`（`status=4`）页签、`DoctorScheduleService.batchCreate` 循环查重改为单次范围查询（同步适配 `DoctorSchedulePropertyTest` 与 `DoctorScheduleServiceTest` 桩）、`StatsService.dashboard` 将 `countServed(doctorId)` 移入医生分支。
* **OpenAPI 客户端自动化生成增强**：待上述 `ProblemDetail` RFC 消除全部信封补丁后，可评估以轻量 `openapi-fetch` 替代 `frontend/src/api/http.ts` 手写路径插值（以不突破 `<= 85 KB gz` 首屏预算为前提）。
* **预发环境（Staging）**：若后续宿主机资源允许，可在 `main` 合入后增设独立演练实例供维护者验证后再批准 `production` 发布。

---

## Detailed Implementation Plan

本实施计划按 **Stage 0 → Stage 1 → Stage 2 → Stage 3** 的有序清单列出全部新建（`Create`）、修改（`Modify`）、移动（`Move`，同时显式列出旧路径 `Delete`）、重生成（`Regenerate`）与删除（`Delete`）文件，每项均使用完整仓库相对路径且不含通配符。本期涉及的派生契约工件（`contracts/openapi.json`、`frontend/src/api/schema.d.ts`）通过 `node tools/sync-api-contract.mjs` 重生成，数据模型文档（`docs/数据模型.md`）通过 `python tools/gen_data_model.py` 重生成；三类受保护历史记录全程免改（见 `Non-Goals`）。全节统一采用 `file:L1-L2` 行号格式与 `30s`/`60s` 时间单位。

### Target Files to Create, Modify, or Delete

#### Stage 0：P0 安全、监控、并发、部署回滚与门禁盲区修复

> **Stage 0 过渡期旧门禁兼容约束**：Stage 0 在 Stage 1 拆除冗余注释与防删测门禁之前合入，此时 `CommentGuardrailsTest`、`comment-quality-gate.yml` 与 `.github/scripts/check-gate-integrity.mjs` 仍生效。实施 Stage 0 时须遵守两项过渡要求：① 凡新增或修改高风险边界方法（`@Transactional`、`*ForUpdate`、`WsTicketStore`、`AuthInterceptor`、`ConsultDeliveryGuard`）按现行 `COMMENT-RISK-DOC` 附 `<= 16` 行契约 Javadoc；② 修改既有门禁测试类（`ArchitectureRulesTest`、`AuthInterceptorTest`、`diff-coverage.test.mjs`）须保持测试方法总数净增 `>= 0`。

1. **`backend/src/main/java/com/yuzhua/security/AuthInterceptor.java`** (`Modify`)
   * **Type / Scope**：Backend Security Interceptor
   * **Proposed Changes**：保留 `request.getContextPath()` 剥离逻辑（`AuthInterceptor.java:L51-L52`，配合 `server.servlet.context-path: /api`）；命中 `@PublicEndpoint` 时检查 HTTP Method，非 `GET`/`HEAD`/`OPTIONS` 且 `allowMutation == false` 调用既有 `reject(response, 403, ...)` 拒绝；对未命中 `@PublicEndpoint` 的 `HandlerMethod`，无有效 JWT 调 `reject(response, 401, ...)`，已登录但剥离 `contextPath` 后路径不在 `/admin/`、`/client/`、`/common/` 三个受控前缀内同样调 `reject(response, 403, ...)`；仅非 `HandlerMethod` 放行，交由 Spring MVC `ResourceHandler` 抛 `NoResourceFoundException` 并经 `GlobalExceptionHandler.handleNotFound` 输出业务 404（HTTP `200` + `EmptyResult`）。
2. **`backend/src/main/java/com/yuzhua/config/WebMvcConfig.java`** (`Modify`)
   * **Type / Scope**：Spring MVC Configuration
   * **Proposed Changes**：将 `AuthInterceptor` 拦截路径扩至 `/**`，精确排除 `/error`、`/actuator/health/**`、`/actuator/prometheus`、`/actuator/metrics/**`、`resourcePattern() + "/**"`、`/v3/api-docs/**`、`/swagger-ui/**`、`/swagger-ui.html`、`/ws/**`；不新增构造函数参数（保持 `WebMvcConfigCacheControlTest` 兼容）。
3. **`backend/src/main/java/com/yuzhua/security/WsTicketStore.java`** (`Create`) & **`backend/src/main/java/com/yuzhua/vo/WsTicketVo.java`** (`Create`)
   * **Type / Scope**：Single-Node WS Ticket Store & Response VO
   * **Proposed Changes**：`WsTicketStore` 实现有界 `ConcurrentHashMap<String, TicketEntry>`（上限 `10,000`，TTL `30s`，注入 `Clock` 便于确定性单测），`issue(LoginUser)` 生成 32 字节 `SecureRandom` Base64URL 令牌前基于阈值/时间窗口（如 `size >= 256` 或距上次清理 `>= 30s` 经 `AtomicLong` CAS 触发）执行惰性过期清理，若清理后仍满上限则抛 `BizException(429, "当前连接请求过多，请稍后重试")`；`consume(String ticket)` 通过 `remove()` 原子一次性消费并校验未过期；不引入 `ScheduledExecutorService` 或 `@Scheduled`（严格遵守 `ARCH-08`）。`WsTicketVo` 定义为 `public record WsTicketVo(String ticket, long expiresInSeconds) {}`。
4. **`backend/src/main/java/com/yuzhua/security/WsHandshakeInterceptor.java`** (`Modify`)
   * **Type / Scope**：WebSocket Handshake Security
   * **Proposed Changes**：改为仅从查询参数 `?ticket=` 读取一次性票据并经 `WsTicketStore.consume` + `AccountGuard.active` 鉴权（无效/过期/失活分别以 HTTP `401`/`403` 拒绝握手），同时移除 `?token=` 查询参数与 `Authorization` 请求头主 JWT 解析逻辑及不再使用的 `JwtUtils` 构造依赖。
5. **`backend/src/main/java/com/yuzhua/controller/common/ConsultWsTicketController.java`** (`Create`)
   * **Type / Scope**：Common REST Controller
   * **Proposed Changes**：新增单一跨端端点 `POST /common/consult/ws-tickets`（复用 `/common/upload` 跨端模式，经 `AuthInterceptor` 保护），从 `UserContext.require()` 校验身份仅允许 `TokenType.CLIENT` 或 `UserRole.DOCTOR`（纯 `ADMIN` 账号抛 `BizException(403, "仅宠主与在诊医生可建立问诊连接")`），调用 `WsTicketStore.issue` 返回 `Result<WsTicketVo>`。
6. **`backend/src/main/java/com/yuzhua/websocket/ConsultDeliveryGuard.java`** (`Modify`), **`backend/src/main/java/com/yuzhua/websocket/ConsultPush.java`** (`Modify`), **`backend/src/main/java/com/yuzhua/websocket/ConsultWebSocketHandler.java`** (`Modify`)
   * **Type / Scope**：WebSocket Delivery & Transaction Isolation
   * **Proposed Changes**：
     * `ConsultDeliveryGuard`：将 `Propagation.REQUIRES_NEW` 全部改为 `@Transactional(propagation = Propagation.NOT_SUPPORTED)`（挂起 `afterCommit` 残留事务同步而不开新事务，不引入账号缓存）；
     * `ConsultPush`：新增包级私有方法 `sendVerified(Conn conn, ConsultWsServerFrame frame)`（专供同线程已通过入口鉴权/写事务校验的同步入站回复使用，严禁用于异步 `afterCommit` 广播），以及 `broadcast` 区分发送方自身 `c == conn` 免重复 `checkBusiness`、仅对端走 `guard.checkBusiness` 的分支；
     * `ConsultWebSocketHandler`：反转 `chat()` 与 `read()` 顺序——先执行 `consultService.send()` / `markRead()`（事务内 `lockMember()` 已验权），成功后再调用免查库的 `ensureJoined(conn, sessionId)` 加入房间（`subscribe()` 维持 `requireMember()`）；`PING` 经入口 `accountGuard.active()` 验活后直接通过 `push.sendVerified(conn, PongFrame)` 回复；入口失活分支直接关闭连接不再调用 `err()`；`runAs` 接收显式入站 `Conn` 引用发送错误帧；使用 `TraceIdFilter.runWithTraceId` 包裹 `afterConnectionEstablished`、`handleTextMessage` 与 `afterConnectionClosed`。
7. **`backend/src/main/java/com/yuzhua/common/GlobalExceptionHandler.java`** (`Modify`) & **`backend/src/main/java/com/yuzhua/common/TraceIdFilter.java`** (`Modify`)
   * **Type / Scope**：Global Error Handling & Tracing
   * **Proposed Changes**：`GlobalExceptionHandler` 对未捕获异常（`handleOther`）与 `code >= 500` 的 `BizException` 返回 `ResponseEntity.status(code).body(EmptyResult.fail(code, msg))`（真实 HTTP 5xx），其余 4xx（含 `429`）保持 HTTP `200` + `EmptyResult` JSON；`TraceIdFilter` 暴露静态 `runWithTraceId(Runnable)` 辅助方法供 WS 回调与定时任务复用。
8. **`backend/src/main/java/com/yuzhua/props/AppProperties.java`** (`Modify`), **`backend/src/main/resources/application.yml`** (`Modify`), **`backend/src/main/resources/application-example.yml`** (`Modify`), **`backend/src/main/java/com/yuzhua/service/FileStorageService.java`** (`Modify`)
   * **Type / Scope**：Upload Free-Space Guard & Upload URL Validation
   * **Proposed Changes**：`AppProperties.upload` 补充 `@Valid` 注解并新增 `minFreeBytes`（`@Min(0)`，默认 `536870912L` 即 `512 MB`），同步在两份 `application*.yml` 写入 `yuzhua.upload.min-free-bytes`；`FileStorageService.store()` 在调用 `Files.getFileStore(base).getUsableSpace()` 之前先执行 `Files.createDirectories(base)`（并支持包级构造注入 `LongSupplier` 可用空间提供者供单测覆盖 `503` 分支），当 `usable - fileSize < minFreeBytes` 时抛 `BizException(503, "存储空间不足，请联系管理员")` 并记录告警日志；新增 `validateSingleUploadUrl(@Nullable String raw)`（校验非空单图 URL 以 `urlPrefix + "/"` 开头且不含 `,`、`..`、`\`、`%2e`、空白、`?`、`#`）与 `validateUploadUrls(@Nullable String raw)`（逗号切分逐项复用 `validateSingleUploadUrl`）。
9. **`sql/migrations/20261202_add_medical_record_unique_appointment.sql`** (`Create`), **`sql/01_schema.sql`** (`Modify`), **`docs/数据模型.md`** (`Regenerate`), **`docs/adr/0004-medical-record-lock-not-unique-key.md`** (`Modify`)
   * **Type / Scope**：Database Schema Migration, Data Model Doc & ADR Supersede
   * **Proposed Changes**：迁移脚本包含：① 全表前置查重 SQL（覆盖含 `deleted = 1` 的全部历史行：`SELECT appointment_id, COUNT(*) FROM medical_record GROUP BY appointment_id HAVING COUNT(*) > 1`）与存量重复归档清理步骤；② `ALTER TABLE medical_record DROP INDEX idx_appointment, ADD UNIQUE KEY uk_medical_record_appointment (appointment_id);`；③ 注释回滚 DDL（`ALTER TABLE medical_record DROP INDEX uk_medical_record_appointment, ADD KEY idx_appointment (appointment_id);`）。同步替换 `sql/01_schema.sql:L318` 索引定义，运行 `python tools/gen_data_model.py` 重生成 `docs/数据模型.md`，并在 `docs/adr/0004-medical-record-lock-not-unique-key.md` 顶部标注已被本迁移替代。
10. **核心业务 Service、Mapper 与定时任务修复 (`Modify`)**：
    * `backend/src/main/java/com/yuzhua/service/AppointmentService.java`：`lockForWrite` 加 `@Transactional(propagation = Propagation.MANDATORY)`；症状图字段接入 `FileStorageService.validateUploadUrls`。
    * `backend/src/main/java/com/yuzhua/mapper/DoctorMapper.java` & `backend/src/main/java/com/yuzhua/service/DoctorService.java`：新增 `selectByIdForUpdate(Long id)`（含 `AND deleted = 0`）；`remove(Long id)` 加 `@Transactional(isolation = Isolation.READ_COMMITTED)` 先锁医生行并强制要求 `status == EnableStatus.DISABLED` 后再校验关联删除；`refreshStats` 加 `@Transactional(isolation = Isolation.READ_COMMITTED)` 先锁医生行再重算；头像 URL 接入 `validateSingleUploadUrl`。
    * `backend/src/main/java/com/yuzhua/service/DoctorReviewService.java`：`submit` 在 `save(r)` 之前先调 `appointmentService.lockForWrite(req.appointmentId())` 校验归属，`submit` 与 `changeStatus` 均加 `@Transactional(isolation = Isolation.READ_COMMITTED)` 并严格按 `appointment -> doctor_review -> doctor` 锁序执行（`selectByIdForUpdate(doctorId)` 置于 `refreshStats` 紧前）；评价晒图字段接入 `validateUploadUrls`。
    * `backend/src/main/java/com/yuzhua/mapper/ConsultMessageMapper.java` & `backend/src/main/java/com/yuzhua/service/ConsultService.java`：`unreadPeerIdsForUpdate` 增加 `LIMIT 500`，返回条数 `== 500` 时调用 `refreshUnread(sid)` 而非清零角标；建问诊症状图接入 `validateUploadUrls`，`send(ConsultMsgType.IMAGE, content)` 接入 `validateSingleUploadUrl`。
    * `backend/src/main/java/com/yuzhua/service/NoticeService.java`：`remove(id)` 先调 `require(id)`（不存在抛 404）并补 `@Transactional`；`changeStatus` 补 `@Transactional`；封面图接入 `validateSingleUploadUrl`。
    * `backend/src/main/java/com/yuzhua/service/SysUserService.java`：`updateProfile` 与 `changeStatus` 补 `@Transactional`；头像接入 `validateSingleUploadUrl`。
    * `backend/src/main/java/com/yuzhua/service/DepartmentService.java`：`changeStatus` 补 `@Transactional`。
    * `backend/src/main/java/com/yuzhua/service/PetService.java` & `backend/src/main/java/com/yuzhua/service/MedicalRecordService.java`：宠物头像接入 `validateSingleUploadUrl`，病历附件图接入 `validateUploadUrls`。
    * `backend/src/main/java/com/yuzhua/task/AppointmentSweepTask.java`：包裹 `TraceIdFilter.runWithTraceId`。
11. **安全矩阵、架构负例、契约与并发测试 (`Create` / `Modify`)**：
    * `backend/src/test/java/com/yuzhua/security/AuthInterceptorTest.java` (`Modify`)：移除反射镜像断言循环，保留并补齐毫秒级纯单测（缺 `@RequireRole` 桩类、匿名写 403、非标准前缀已登录 403、非 `HandlerMethod`、`OPTIONS`、过期/篡改令牌、`AccountGuard=false`、`afterCompletion`）。
    * `backend/src/test/java/com/yuzhua/security/EndpointAuthMatrixTest.java` (`Create`)：标注 `@Tag("meta")`，复用无库 Spring MVC 切片（`MinimalOpenApiConfig` 同款机制）加载全部 `@RestController` + `WebMvcConfig` + `AuthInterceptor`；建立静态全站 `(HttpMethod, PathTemplate, AuthPolicy)` 权限基准表（Stage 0 共 93 条操作），双向校验 `RequestMappingHandlerMapping` 全部 `com.yuzhua` 端点，并逐条带 `contextPath("/api")` 经 `HandlerExecutionChain` 执行拦截器 `preHandle` 校验 4 类身份放行或业务 `401`/`403` 拒绝。
    * `backend/src/test/java/com/yuzhua/arch/ArchitectureRulesTest.java` (`Modify`)：`ARCH-06` 新增拦截非 `@GetMapping` 标注 `allowMutation=false` 的 `@PublicEndpoint`；为 `ARCH-01`/`07`/`08`/`09`/`10` 补齐 5 个编译期反向负例夹具，使全部 10 条规则均具备编译期反向负例夹具。
    * `backend/src/test/java/com/yuzhua/contract/OpenApiContractTest.java` (`Modify`)：新增含 `password`/`tokenVersion` 字段的模拟 Schema 敏感字段防泄露负例测试。
    * `backend/src/test/java/com/yuzhua/security/WsTicketStoreTest.java` (`Create`)：注入可控 `Clock` 覆盖一次性并发消费、`30s` 过期惰性清理与 `10,000` 满载返回 `BizException(429)` 边界。
    * `backend/src/test/java/com/yuzhua/security/WsHandshakeInterceptorTest.java` (`Modify`)：更新为仅接受 `?ticket=` 握手，拒收 `?token=` 与 `Authorization` 请求头，并同步移除 `JwtUtils` 构造参数。
    * `backend/src/test/java/com/yuzhua/common/GlobalExceptionHandlerTest.java` (`Modify`)：断言 500/503 返回真实 HTTP 状态码与 `EmptyResult` JSON，4xx（含 429）保持 HTTP `200` + `EmptyResult` JSON。
    * `backend/src/test/java/com/yuzhua/config/AppPropertiesValidationTest.java` (`Modify`)：校验 `upload.minFreeBytes < 0` 触发 `@Valid` 失败。
    * `backend/src/test/java/com/yuzhua/service/FileStorageServiceTest.java` (`Modify`)：新增目录未预先创建时的正常上传、可用空间不足 503、单图拒逗号及逗号多图 URL 校验（正常多图、外链混入、`..`/`%2e`/`?`）单测。
    * `backend/src/test/java/com/yuzhua/service/AppointmentServiceTest.java` (`Modify`), `backend/src/test/java/com/yuzhua/service/AppointmentStatePropertyTest.java` (`Modify`), `backend/src/test/java/com/yuzhua/service/SysUserServiceTest.java` (`Modify`), `backend/src/test/java/com/yuzhua/service/WriteSemanticsTest.java` (`Modify`), `backend/src/test/java/com/yuzhua/service/DoctorReviewServiceTest.java` (`Modify`), `backend/src/test/java/com/yuzhua/service/ConsultServiceTest.java` (`Modify`)：同步为全部 8 个注入 `FileStorageService` 的 Service 单测补传 `FileStorageService` 桩（明确包含 `SysUserServiceTest.java:L60`、`WriteSemanticsTest.java:L97,L193,L307,L322` 4 处子类构造、`AppointmentStatePropertyTest.java:L366` `PetService` 构造）；更新 `ConsultServiceTest.java:L259` 合法上传图片路径样例；更新 `DoctorReviewServiceTest.java:L96` 桩 `lockForWrite` 替代 `requireMine`；补充医生未停诊禁删、评价锁序、500 条分批已读不误清零与 `NoticeService.remove` 404 断言。
    * `backend/src/test/java/com/yuzhua/websocket/ConsultDeliveryGuardTest.java` (`Modify`), `backend/src/test/java/com/yuzhua/websocket/ConsultPushTest.java` (`Modify`), `backend/src/test/java/com/yuzhua/websocket/ConsultWebSocketHandlerTest.java` (`Modify`)：验证 `NOT_SUPPORTED` 注解、`PING` 单次验活、`chat()` 先 `send()` 后入房、`sendVerified` 仅同步入站边界与 `Conn` 隔离错误帧。
    * `backend/src/test/java/com/yuzhua/it/MedicalRecordConcurrencyIT.java` (`Create`)：真实 MySQL Testcontainers 并发双线程为同一预约建病历，断言数据库唯一约束确保仅成功 1 条。
    * `backend/src/test/java/com/yuzhua/it/ConsultWebSocketIT.java` (`Modify`) & `backend/src/test/java/com/yuzhua/it/ObservabilityIT.java` (`Modify`)：验证 `POST /common/consult/ws-tickets` 换票握手与停用后 `1008` 断开；在 `ObservabilityIT` 内部 `@TestConfiguration` 新增 `@Hidden` 受控测试端点 `GET /client/__test/boom`（携带合法用户端 JWT 触发未捕获异常），断言返回真实 HTTP `500` 且 `/api/actuator/prometheus` 产生 `status="500"` 样本。
12. **前端 HTTP、WS 换票与单测修复 (`Modify`)**：
    * `frontend/src/api/http.ts`：实现四象限响应矩阵（`204` 返回 `undefined`；其余 `2xx` 缺数字 `code` 抛协议异常；非 2xx JSON 提取 `msg` 并挂 `.code` 遵循 `cfg.silent` 与 401 重登；非 2xx 网关 HTML 降级抛出通用提示并挂 `err.code = status`）。
    * `frontend/src/api/common.ts`：新增 `issueConsultWsTicket(kind: AuthKind = 'client'): Promise<Schema<'WsTicketVo'>>`，调用 `post('/common/consult/ws-tickets', undefined, { kind, silent: true })`。
    * `frontend/src/utils/consultSocket.ts`：构造选项新增必填 `issueTicket: () => Promise<{ ticket: string; expiresInSeconds: number }>` 依赖注入（零 `api/*` 导入，保持 Node 原生单测可执行）；建连前换票再以 `/api/ws/consult?ticket=...` 握手；维护 `connectGeneration` 防 `close()` 期间在途换票重入；收到换票业务 `err.code` 为 `401`/`403` 或 WS `CloseEvent.code === 1008` 时立即进入终态停止重连。
    * `frontend/src/components/ConsultPanel.vue`：从已有 `@/api/common` 导入 `issueConsultWsTicket` 并向 `new ConsultSocket({ ... })` 传入 `issueTicket: () => issueConsultWsTicket(options.kind)`。
    * `frontend/tests/http.test.mjs` & `frontend/tests/consult-socket.test.mjs`：更新 `http.test.mjs:L297` 区分 `204` 与 `200` 空体，补齐非 2xx JSON/HTML 错误解析、`silent`、异步换票取消竞态、业务 `401`/`403` 与 `CloseEvent 1008` 终态单测。
13. **容器 Nginx WS 日志恢复与宿主机外层限流指引 (`Modify`)**：
    * `deploy/nginx/default.conf`：仅移除 `location /api/ws/` 中的 `access_log off` 与 `error_log /dev/null crit`（`deploy/nginx/default.conf:L48,L50`），保持原样透传 `/api` 与 `client_max_body_size 30m` 不变。
    * `docs/部署步骤.md`：在宿主机外层 HTTPS Nginx 反代示例章节补充针对 `/api/client/auth/login`、`/api/client/auth/register`、`/api/admin/auth/login`、`/api/common/upload`、`/api/common/consult/ws-tickets` 的 `limit_req_zone` + `limit_req_status 429` JSON 推荐配置。
14. **覆盖率防未追踪跳过 (`Modify`)**：
    * `tools/check-diff-coverage.mjs`：受检目标文件缺失于覆盖率报告时按有效代码行计为未覆盖并输出 `UNTRACKED_IN_COVERAGE`；TS 侧使用 Node 22 内置 `node:module` `stripTypeScriptTypes(source, { mode: 'strip' })` 识别纯类型文件，Java 侧基于 `jacoco.xml`/字节码跳过无指令纯接口；从 `tools/check-diff-coverage.mjs:L157` 排除正则中移除 `config`。
    * `frontend/tests/meta/diff-coverage.test.mjs`：更新原 `OpenApiConfig.java` 豁免断言（`diff-coverage.test.mjs:L60-L64,L190-L192`）为校验 `config/` 纳入范围、保留 `vo/`/`dto/` 豁免；新增「新增零覆盖可执行文件失败」与「纯接口/纯类型不误报」双用例。
15. **容器编排、E2E 前置短路与解耦式自动回滚 (`Modify`)**：
    * `compose.yaml`：将后端与前端镜像名参数化为 `${YUZHUA_BACKEND_IMAGE:-yuzhua-backend:local}` 与 `${YUZHUA_WEB_IMAGE:-yuzhua-web:local}`。
    * `.github/workflows/docker.yml`：将路径正则扩至 `^(frontend/|deploy/|compose\.yaml$|sql/|contracts/|backend/src/main/|backend/pom\.xml$)` 并前置到 `checkout` 之后、Buildx 之前；未命中时仅跑 `docker compose config --quiet` 即短路通过；命中时接入 `docker/setup-buildx-action` + `docker/build-push-action`（`load: true`，复用 `scope=yuzhua-backend` 与 `scope=yuzhua-web`，传入 `build-args: VITE_DEMO_PASSWORD=123456`），并将 `docker compose up -d --build --wait` 改为 `docker compose up -d --no-build --wait --wait-timeout 360`。
    * `.github/workflows/deploy.yml`：删除独立 `preflight` Job（将密钥与 `$DEPLOY_PATH` 检查并入 `deploy` 首步），移除 `build`（保持 Job ID `build`、`name: build-and-push`）的 `needs: preflight` 且不绑 `environment: production`；移除 workflow 级 `concurrency`，在 `deploy` 施加 `concurrency: { group: production-deploy, cancel-in-progress: false }` 与 `timeout-minutes: 30`；`deploy` 条件改为 `github.event_name == 'workflow_dispatch' && !cancelled() && (needs.build.result == 'success' || (needs.build.result == 'skipped' && inputs.image_tag != ''))`；在 `deploy` 内 `actions/checkout` 目标 SHA 同步 `compose.yaml` 至宿主机、用 `docker compose --env-file .env --env-file .release.env up -d --no-build --wait --wait-timeout 360` 启动、活站冒烟补充 `GET /api/client/catalog/home` JSON 断言、冒烟通过后原子更新 `.last-good-release` 与 `.last-good-compose.yaml`、仅 `switched == 'true'` 且存在 `.last-good-release` 时配套回滚二者并复核探针；将 `docker logout ghcr.io` 与本机 SSH 密钥清理统一延后至冒烟与回滚结束后的 `if: always()` / `trap` 步骤。
16. **`contracts/openapi.json`** (`Regenerate`) & **`frontend/src/api/schema.d.ts`** (`Regenerate`)
    * **Type / Scope**：Derived API Contract Artifacts
    * **Proposed Changes**：运行 `node tools/sync-api-contract.mjs` 同步新增的 `POST /common/consult/ws-tickets` 与 `WsTicketVo`。

---

#### Stage 1：外围检查裁剪、CI 收敛与两级自动合入

*(线上平台切换须严格按 [Technical Plan §3.3](#33-目录前缀-tier-a-控制面ruleset-策略与无死锁-5-步切换) 的无死锁 5 步顺序执行。)*

17. **删除 5 个冗余工作流 (`Delete`)**：
    * `.github/workflows/comment-quality-gate.yml`
    * `.github/workflows/commitlint.yml`
    * `.github/workflows/localize-dependabot.yml`
    * `.github/workflows/pr-agent.yml`
    * `.github/workflows/scheduled-quality.yml`
18. **删除重复注释静态检查与旧元测试 (`Delete`)**：
    * `backend/src/test/java/com/yuzhua/arch/CommentGuardrailsTest.java`
    * `frontend/tools/eslint-plugin-comment-guard.mjs`
    * `frontend/tests/meta/comment-guard.test.mjs`
    * `frontend/tests/audit-tests-llm.test.mjs`
    * `frontend/tests/collect-test-metrics.test.mjs`
19. **删除 12 个 `.github/scripts` 门禁与机器人脚本 (`Delete`)**：
    * `.github/scripts/check-gate-integrity.mjs`
    * `.github/scripts/gate-integrity.test.mjs`
    * `.github/scripts/comment-review-gate.mjs`
    * `.github/scripts/comment-gate.test.mjs`
    * `.github/scripts/comment-review-rubric.md`
    * `.github/scripts/extract-comment-diff.mjs`
    * `.github/scripts/lib/llm-client.mjs`
    * `.github/scripts/verify-label-actor.mjs`
    * `.github/scripts/localize-dependabot.mjs`
    * `.github/scripts/localize-dependabot.test.mjs`
    * `.github/scripts/package.json`
    * `.github/scripts/package-lock.json`
20. **删除 7 个废弃 `.guardrails` 夹具及 2 个根目录废弃配置 (`Delete`)**：
    * `.guardrails/golden-comments/golden.fixture.json`
    * `.guardrails/redteam-fixtures/redteam.fixture.json`
    * `.guardrails/llm-gate-config.json`
    * `.guardrails/banned-terms.json`
    * `.guardrails/suppression-budget.json`
    * `.guardrails/mutation-baseline.json`
    * `.guardrails/human-maintainers.json`
    * `commitlint.config.cjs`
    * `.pr_agent.toml`
21. **删除 5 个注释/LLM/指标脚本与 11 个重叠离线 QA 脚本（共 16 个，`Delete`）**：
    * 注释、LLM 审计与指标聚合脚本（5 个）：
      * `tools/comment-audit-baseline.mjs`
      * `tools/check-issue-refs.mjs`
      * `tools/audit-tests-llm.mjs`
      * `tools/audit-tests-rubric.md`
      * `tools/collect-test-metrics.mjs`
    * 与 `*IT`/E2E 重叠的离线 QA 脚本（11 个，含 `acceptance.mjs`、`qa_env.py` 及 9 个手工回归脚本）：
      * `tools/acceptance.mjs`
      * `tools/qa_env.py`
      * `tools/audit_regression.mjs`
      * `tools/business_rules_check.mjs`
      * `tools/read_receipt_check.mjs`
      * `tools/schedule_status_check.mjs`
      * `tools/main_flow_check.mjs`
      * `tools/trace_id_check.mjs`
      * `tools/dashboard_query_check.mjs`
      * `tools/business_qa.py`
      * `tools/prepare_business_demo.py`
22. **`tools/main_flow_browser.mjs`** (`Modify`)
    * **Type / Scope**：Standalone Browser E2E Script
    * **Proposed Changes**：移除 `--config` 分支对已删 `tools/qa_env.py` 的调用，保留 `--standalone` 与显式 `--base-url`/`--api-url` 启动路径。
23. **`.github/CODEOWNERS`** (`Modify`)
    * **Type / Scope**：Tier A Directory-Prefix Ownership Control Plane（37 条根锚定路径规则）
    * **Proposed Changes**：重写为完整目录前缀锁（完整覆盖既有活跃门禁与跨切面契约/安全边界）：
      ```text
      # 1. 安全、错误信封、配置与运行资源
      /backend/Dockerfile @chake111
      /backend/lombok.config @chake111
      /backend/config/** @chake111
      /backend/src/main/resources/** @chake111
      /backend/src/main/java/com/yuzhua/security/** @chake111
      /backend/src/main/java/com/yuzhua/config/** @chake111
      /backend/src/main/java/com/yuzhua/common/GlobalExceptionHandler.java @chake111
      /backend/src/main/java/com/yuzhua/consult/ws/** @chake111
      /frontend/index.html @chake111
      /frontend/src/api/http.ts @chake111

      # 2. 对外契约与表结构
      /contracts/openapi.json @chake111
      /sql/** @chake111

      # 3. 核心测试、前端元测试、门禁与构建依赖
      /backend/pom.xml @chake111
      /backend/src/test/java/com/yuzhua/security/** @chake111
      /backend/src/test/java/com/yuzhua/arch/** @chake111
      /backend/src/test/java/com/yuzhua/contract/** @chake111
      /backend/src/test/java/com/yuzhua/it/** @chake111
      /.github/** @chake111
      /.guardrails/** @chake111
      /.trivy* @chake111
      /.jscpd.json @chake111
      /package.json @chake111
      /package-lock.json @chake111
      /tools/** @chake111
      /frontend/tools/** @chake111
      /frontend/package.json @chake111
      /frontend/package-lock.json @chake111
      /frontend/eslint.config.js @chake111
      /frontend/vite.config.ts @chake111
      /frontend/stryker.config.mjs @chake111
      /frontend/knip.json @chake111
      /frontend/tsconfig*.json @chake111
      /frontend/tests/meta/** @chake111
      /frontend/tests/mutation-policy.test.mjs @chake111
      /frontend/tests/payment-ticket.browser.mjs @chake111

      # 4. 编排与发布
      /compose.yaml @chake111
      /deploy/** @chake111
      ```
24. **`.github/workflows/ci.yml`** (`Modify`), **`.github/workflows/docker.yml`** (`Modify`), **`.github/workflows/deploy.yml`** (`Modify`), **`.trivy.yaml`** (`Modify`)
    * **Type / Scope**：Consolidated CI Pipelines & Scanner Config
    * **Proposed Changes**：
      * `.github/workflows/ci.yml`：删除 `cross-stack-quality` Job、注释基线、`--baseline .guardrails/mutation-baseline.json`（`ci.yml:L65,L168`）、`--report-out`（`ci.yml:L67,L170`）、`tools/collect-test-metrics.mjs`（`ci.yml:L69-L79,L216-L226`）、JUnit 输出参数（`ci.yml:L121,L125`）、内联 95% 覆盖脚本（`ci.yml:L131-L154`）以及 `.github/scripts` 测试步骤（`ci.yml:L210-L215`）；将 `npx --yes jscpd` 并入 `frontend`；变异步骤固定 `--mode enforce`（全量运行对应端 `tier1` 目标）；保持 `permissions: contents: read`，在 `frontend` Job 末步对 `pull_request` 事件读取 `.github/CODEOWNERS` 与 `git diff --name-only "$DIFF_BASE...HEAD"` 将中文控制面命中摘要写入 `$GITHUB_STEP_SUMMARY`。
      * `.github/workflows/docker.yml`：在运行态分支新增 Trivy 镜像扫描步骤（使用与 `security.yml` 相同 SHA 锁定的 `aquasecurity/trivy-action`，`scan-type: image`、`exit-code: 1`、`severity: CRITICAL,HIGH`、`ignore-unfixed: true` 分别扫描 `yuzhua-backend:local` 与 `yuzhua-web:local`，不上传 SARIF，保持 `permissions: contents: read`）。
      * `.github/workflows/deploy.yml`：从 `paths-ignore`（`deploy.yml:L12-L13`）清理已删的 `.pr_agent.toml` 与 `commitlint.config.cjs`。
      * `.trivy.yaml`：清理已删的 `.github/workflows/scheduled-quality.yml` 与 `tools/qa_env.py` 豁免条目。
25. **`.guardrails/mutation-policy.json`** (`Modify`), **`tools/run-incremental-mutation.mjs`** (`Modify`), **`frontend/tests/mutation-policy.test.mjs`** (`Modify`)
    * **Type / Scope**：Focused Core `tier1` Mutation Gate
    * **Proposed Changes**：`.guardrails/mutation-policy.json` 保留既有 `{ "schemaVersion": 1, "tier1Floor": 70, "java": { "tier1": [...] }, "ts": { "tier1": [...] } }` 结构，删除 `tier2`/`tier3`，全部使用仓库相对文件路径（Stage 1 初始 3 项：`backend/src/main/java/com/yuzhua/security/AuthInterceptor.java`、`frontend/src/utils/paymentDeadline.ts`、`frontend/src/utils/consultPanelState.ts`；`frontend/stryker.config.mjs` 无需修改）；`tools/run-incremental-mutation.mjs` 删除 `--baseline`、`--scope nightly` 与多档棘轮回落，改为对指定 `--lang` 直接运行 `policy[lang].tier1` 全部模块并以 `scorePct >= policy.tier1Floor`（70%）作为 `--mode enforce` 判败阈值；`frontend/tests/mutation-policy.test.mjs` 精简为动态读取 `.guardrails/mutation-policy.json` 校验 schema、`tier1Floor` 及目标文件真实存在（不硬编码路径）。
26. **`package.json`** (`Modify`), **`package-lock.json`** (`Modify`), **`tools/run-check.mjs`** (`Create`), **`frontend/package.json`** (`Modify`), **`frontend/package-lock.json`** (`Modify`), **`frontend/eslint.config.js`** (`Modify`), **`backend/pom.xml`** (`Modify`)
    * **Type / Scope**：Root Validation Entry & Dependency Cleanup
    * **Proposed Changes**：
      * 根 `package.json`/`package-lock.json`：移除 `@commitlint/*` 依赖，新增 `check:l1`、`check:l2`、`sync:api` 脚本；
      * `tools/run-check.mjs`：`check:l1` 依次执行后端 `mvn test`、前端 `api:check`/`typecheck`/`lint`/`style-guard`/`deadcode`/`test`、`docker compose config -q`；`check:l2` 依次执行后端 `mvn --batch-mode --no-transfer-progress verify`、前端 `npm run verify` + `npm run test:lcov-report`、双端 `check-diff-coverage.mjs`（本地默认 `DIFF_BASE` 优先取 `origin/main`，不可用时回退 `HEAD~1`）、双端 `run-incremental-mutation.mjs --mode enforce`、`npx --yes jscpd` 与 `docker compose config -q`（遇任一子命令非零立即退出）；`sync:api` 调用 `node tools/sync-api-contract.mjs`；
      * `frontend/package.json` & `frontend/package-lock.json`：移除 `eslint-plugin-jsdoc` 依赖；删除 `test:report` 与 `test:coverage`（原硬编码 `tableDensity.ts` 95% 阈值）；`test:lcov-report` 去除 `../output/test-metrics` 与 JUnit reporter，仅产出 `coverage/lcov.info`；`verify` 调整为 `npm run api:check && npm run typecheck && npm run lint && npm run style-guard && npm run deadcode && npm run test && npm run build && npm run bundle-budget`；
      * `frontend/eslint.config.js`：移除 `commentGuard` 插件、`eslint-plugin-jsdoc` 与 `eslint.config.js:L222` `jsdoc/no-types`；
      * `backend/pom.xml`：移除不再使用的 `javaparser-core` 测试依赖（`pom.xml:L132-L137`）。
27. **工程文档与 Agent 技能同步 (`Modify`)**：
    * `README.md`：同步清理已删工作流（`comment-quality-gate.yml`、`scheduled-quality.yml`、`localize-dependabot.yml`）、`CommentGuardrailsTest`、`commitlint.config.cjs` 与 40 模块变异基线描述，补充两级治理与根目录 `check:l1`/`check:l2` 入口；
    * `AGENTS.md`：删除 L2 注释基线与 `.github/scripts/*.test.mjs` 引用，更新 L1/L2 校验说明为 `npm run check:l1`/`check:l2`，注释规范转为工程约定；
    * `backend/AGENTS.md`：移除 `CommentGuardrailsTest` 与 `javaparser-core` 门禁引用；
    * `frontend/AGENTS.md`：移除 `eslint-plugin-comment-guard`、`eslint-plugin-jsdoc` 与 `test:coverage` 95% 硬编码描述；
    * `deploy/AGENTS.md`：同步 `deploy.yml` 解耦式 `workflow_dispatch` 审批发布与配套回滚流程；
    * `docs/工程规范与门禁说明.md`：重写门禁清单、工作流列表、7 目标 `tier1` 变异策略与目录前缀 `CODEOWNERS`；
    * `docs/接口文档.md`：清理残留 `axios` 描述，补充 `POST /common/consult/ws-tickets`；
    * `docs/部署步骤.md`：同步 `production` 人工审批、参数化 `compose.yaml` 与回滚操作步骤，明确 `SchedulerLease` 单机防重入定位；
    * `tools/README.md`：删去已删 16 个脚本的目录说明，新增 `tools/run-check.mjs`；
    * `.agents/skills/verify-gate/SKILL.md`：移除注释基线、指标聚合与 `.github/scripts` 测试步骤，接入 `npm run check:l1`/`check:l2`；
    * `.agents/skills/create-pr/SKILL.md`：移除 `commitlint` 命令校验，保留 Conventional Commits 中文主题人工约定；
    * `.agents/skills/e2e-and-artifacts/SKILL.md`：移除 `tools/qa_env.py` 与 `tools/acceptance.mjs` 引用；
    * `.agents/skills/test-audit/SKILL.md`：移除已删离线 LLM 审计与 `collect-test-metrics.mjs` 说明，收敛为按需测试重构指引。

---

#### Stage 2：高信号契约修复、7 处 `PATCH` 与纯规则 `Policy` 抽离

28. **查询与写命令 DTO（原 8 个查询 DTO 拆为 10 个全部标 `@ParameterObject` + 4 个写请求体 DTO，`Modify` / `Create` / `Delete`）**：
    * `Modify`（全部标注 `@ParameterObject`）：
      * `backend/src/main/java/com/yuzhua/dto/AppointmentQuery.java`
      * `backend/src/main/java/com/yuzhua/dto/ConsultMessageQuery.java`
      * `backend/src/main/java/com/yuzhua/dto/PageQuery.java`
      * `backend/src/main/java/com/yuzhua/dto/PetQuery.java`
      * `backend/src/main/java/com/yuzhua/dto/RecordQuery.java`
      * `backend/src/main/java/com/yuzhua/dto/UserQuery.java`
    * `Create`（4 个按端拆分查询 DTO + 4 个强类型写请求体 DTO）：
      * `backend/src/main/java/com/yuzhua/dto/ClientConsultQuery.java`（标注 `@ParameterObject`，不含 `moderateStatus`，供用户端及医生端 `GET /admin/consult/sessions`）
      * `backend/src/main/java/com/yuzhua/dto/AdminConsultQuery.java`（标注 `@ParameterObject`，仅供管理员 `GET /admin/consult/page`）
      * `backend/src/main/java/com/yuzhua/dto/ClientDoctorQuery.java`（标注 `@ParameterObject`，不含 `status`）
      * `backend/src/main/java/com/yuzhua/dto/AdminDoctorQuery.java`（标注 `@ParameterObject`）
      * `backend/src/main/java/com/yuzhua/dto/EnableStatusUpdateForm.java`（`record EnableStatusUpdateForm(@NotNull EnableStatus status)`）
      * `backend/src/main/java/com/yuzhua/dto/NoticeStatusUpdateForm.java`（`record NoticeStatusUpdateForm(@NotNull NoticeStatus status)`）
      * `backend/src/main/java/com/yuzhua/dto/ConsultModerateForm.java`（`record ConsultModerateForm(@NotNull ConsultModerationStatus moderateStatus, @Size(max = 255) @Nullable String reason)`）
      * `backend/src/main/java/com/yuzhua/dto/MessageHiddenForm.java`（`record MessageHiddenForm(@NotNull @Min(0) @Max(1) Integer hidden, @Size(max = 255) @Nullable String reason)`）
    * `Delete`（已由按端拆分 DTO 替代）：
      * `backend/src/main/java/com/yuzhua/dto/ConsultQuery.java`
      * `backend/src/main/java/com/yuzhua/dto/DoctorQuery.java`
29. **响应 VO 投影安全非空收敛、`AdminProfileVo` 与 `AppointmentVo.sessionId` 清理 (`Create` / `Modify`)**：
    * `Create`：`backend/src/main/java/com/yuzhua/vo/AdminProfileVo.java`（`public record AdminProfileVo(Long id, String username, @Nullable String name, @Nullable String avatar, TokenType typ, @Nullable UserRole role, @Nullable Long doctorId, @Nullable String doctorName, @Nullable String departmentName) {}`——保留 `name` 与 `role` 可空以匹配 `admin_user.real_name` 可空、`AdminUserServiceTest` 及前端 `Partial<LoginVo>`）。
    * `Modify`（仅修改实际含 `@Nullable` 字段的 **14 个 VO**，不含已零 `@Nullable` 的 8 个 VO；收敛原则为仅收紧在所有查询投影（含 `.select(...)`）与新建后 `toVo()` 路径中恒定非空的主键 `id`、业务唯一键、核心外键与必选标题/姓名，对局部投影或未重载的数据库默认值字段保持 `@Nullable` 或同步补全投影）：
      * `backend/src/main/java/com/yuzhua/vo/AdminDoctorDetailVo.java`
      * `backend/src/main/java/com/yuzhua/vo/AppointmentVo.java`（同步移除 [ADR-0001](../adr/0001-consult-decoupled-from-appointment.md) 残留字段 `sessionId`，`AppointmentVo.java:L52`）
      * `backend/src/main/java/com/yuzhua/vo/ConsultMessageVo.java`
      * `backend/src/main/java/com/yuzhua/vo/ConsultSessionVo.java`
      * `backend/src/main/java/com/yuzhua/vo/DepartmentVo.java`
      * `backend/src/main/java/com/yuzhua/vo/DoctorVo.java`
      * `backend/src/main/java/com/yuzhua/vo/LoginVo.java`（收紧 `id`/`username`/`typ` 非空，其余与 `AdminProfileVo` 保持兼容）
      * `backend/src/main/java/com/yuzhua/vo/MedicalRecordVo.java`
      * `backend/src/main/java/com/yuzhua/vo/NoticeVo.java`（`content`/`cover`/`publishBy` 及未全量投影字段保持 `@Nullable`，或同步在 `NoticeService.pagePublished`/`listLatest` `.select(...)` 补全 `status`/`viewCount`/`createTime` 后收紧）
      * `backend/src/main/java/com/yuzhua/vo/PetDisplayVo.java`
      * `backend/src/main/java/com/yuzhua/vo/PetVo.java`
      * `backend/src/main/java/com/yuzhua/vo/ReviewVo.java`
      * `backend/src/main/java/com/yuzhua/vo/ScheduleVo.java`
      * `backend/src/main/java/com/yuzhua/vo/UserVo.java`
30. **全部 21 个 Controller 契约规范化（12 管理端 + 7 用户端 + 2 公共端，`Modify`）**：
    * **全量统一改动**：全部 21 个 Controller 补类级 `produces = MediaType.APPLICATION_JSON_VALUE`（`UploadController` 补 `consumes = MediaType.MULTIPART_FORM_DATA_VALUE`），全部 `@Operation` 补显式确定性 `operationId`（格式 `<scope><Resource><Action>`；示例：`CatalogController` 使用 `listClientDepartments`、`listClientDoctorSchedules`，`ScheduleController` 使用 `listAdminSchedules`、`batchCreateSchedules`、`stopSchedule`、`updateSchedule`）。
    * **管理端 12 个 (`Modify`)**：
      * `backend/src/main/java/com/yuzhua/controller/admin/AdminAppointmentController.java`
      * `backend/src/main/java/com/yuzhua/controller/admin/AdminAuthController.java`（`profile` 改返 `Result<AdminProfileVo>`）
      * `backend/src/main/java/com/yuzhua/controller/admin/AdminConsultController.java`（删 `POST /admin/consult/{id}/read`；`moderate` 与 `hideMessage` 改 `@PatchMapping` + `@Valid @RequestBody`；`GET /admin/consult/page` 改用 `AdminConsultQuery`，医生端 `GET /admin/consult/sessions` 改用 `ClientConsultQuery`）
      * `backend/src/main/java/com/yuzhua/controller/admin/AdminPetController.java`
      * `backend/src/main/java/com/yuzhua/controller/admin/AdminRecordController.java`（删恒抛 403 的 `DELETE /admin/record/{id}`）
      * `backend/src/main/java/com/yuzhua/controller/admin/AdminReviewController.java`（`changeStatus` 改 `@PatchMapping` + `@Valid @RequestBody EnableStatusUpdateForm`）
      * `backend/src/main/java/com/yuzhua/controller/admin/AdminUserController.java`（`changeStatus` 改 `@PatchMapping` + `@Valid @RequestBody EnableStatusUpdateForm`；并列注入 `SysUserService` 与 `AdminUserDetailQuery` 承接 `GET /admin/user/{id}`）
      * `backend/src/main/java/com/yuzhua/controller/admin/DepartmentController.java`（`changeStatus` 改 `@PatchMapping` + `@Valid @RequestBody EnableStatusUpdateForm`；`list` 摘要改为 `"已启用科室（下拉选项用）"`）
      * `backend/src/main/java/com/yuzhua/controller/admin/DoctorController.java`（`changeStatus` 改 `@PatchMapping` + `@Valid @RequestBody EnableStatusUpdateForm`；改用 `AdminDoctorQuery`）
      * `backend/src/main/java/com/yuzhua/controller/admin/NoticeController.java`（`changeStatus` 改 `@PatchMapping` + `@Valid @RequestBody NoticeStatusUpdateForm`）
      * `backend/src/main/java/com/yuzhua/controller/admin/ScheduleController.java`
      * `backend/src/main/java/com/yuzhua/controller/admin/StatsController.java`
    * **用户端 7 个 + 公共端 2 个 (`Modify`)**：
      * `backend/src/main/java/com/yuzhua/controller/client/AppointmentController.java`
      * `backend/src/main/java/com/yuzhua/controller/client/AuthController.java`
      * `backend/src/main/java/com/yuzhua/controller/client/CatalogController.java`（改用 `ClientDoctorQuery`）
      * `backend/src/main/java/com/yuzhua/controller/client/ConsultController.java`（改用 `ClientConsultQuery`）
      * `backend/src/main/java/com/yuzhua/controller/client/PetController.java`
      * `backend/src/main/java/com/yuzhua/controller/client/RecordController.java`
      * `backend/src/main/java/com/yuzhua/controller/client/ReviewController.java`
      * `backend/src/main/java/com/yuzhua/controller/common/UploadController.java`
      * `backend/src/main/java/com/yuzhua/controller/common/ConsultWsTicketController.java`
31. **CORS `PATCH`、`OpenApiConfig` 与前端 `PATCH`/`sessionId` 同步 (`Modify`)**：
    * `backend/src/main/java/com/yuzhua/config/WebMvcConfig.java`：CORS `allowedMethods` 增补 `"PATCH"`。
    * `backend/src/main/java/com/yuzhua/config/OpenApiConfig.java`：保留既有 `CODED_ENUMS` 编译期列表与 `registerWsFrames()`，仅移除 `OpenApiConfig.java:L337` 的 `catch (Exception ignored)` 改为抛出 `IllegalStateException`（避免异常被静默吞没）。
    * `frontend/src/api/types.ts`, `frontend/src/api/http.ts`, `frontend/src/api/admin.ts`：`types.ts` 中 `HttpMethod` 增补 `'patch'`、导出 `AdminProfileVo` 并直接删除已无用的 `FlattenQuery`；`http.ts` 导出 `patch()`；`admin.ts` 中 7 处状态/处置调用（`toggleDoctor`、`toggleDepartment`、`reviewStatus`、`noticeStatus`、`userStatus`、`hideConsultMessage`、`moderateConsult`）改走 `patch()` 传 JSON 请求体（导出函数签名不变）。
    * `frontend/src/views/client/OrderDetail.vue` & `frontend/src/views/client/MyOrders.vue`：移除残留 `sessionId` 展示（含 `MyOrders.vue:L176`）。
    * `frontend/tests/http.test.mjs`：补齐 `patch()` 请求方法与 JSON 序列化单测。
32. **纯规则 `Policy` 抽离、聚合查询解耦与既有 Service 委托 (`Create` / `Modify`)**：
    * `Create`（零框架纯策略包与聚合详情查询）：
      * `backend/src/main/java/com/yuzhua/domain/policy/package-info.java`（标注 `@NullMarked`）
      * `backend/src/main/java/com/yuzhua/domain/policy/AppointmentPolicy.java`（纯规则：`validateIdempotencyKey`、`isPayExpired`、`isVisitOverdue`、`assertCanCancel`、`assertCanAccept`、`assertCanFinish`、`assertCanPay`）
      * `backend/src/main/java/com/yuzhua/domain/policy/ConsultPolicy.java`（纯规则：`validateMessageContent`、`buildPreview`、`assertParticipantAccess`、`assertCanSend`、`assertCanAccept`、`assertCanClose`）
      * `backend/src/main/java/com/yuzhua/domain/policy/SchedulePolicy.java`（纯规则：`validateTimeRange`、`expandBatchDates`、`assertBatchLimit`、`isSlotBookable`）
      * `backend/src/main/java/com/yuzhua/service/AdminUserDetailQuery.java`（承接 `GET /admin/user/{id}` 跨表聚合详情）
    * `Modify`（保留 `extends ServiceImpl` 与既有 `ARCH-02`）：
      * `backend/src/main/java/com/yuzhua/service/AppointmentService.java`：委托 `AppointmentPolicy`（保持 `noRollbackFor = VisitOverdueException.class` 同事务不变量）；仅删除 `loadVoLookup` 中的 `sessionIds` 查询块（`AppointmentService.java:L619-L626`）、`VoLookup.sessionIds`（`L695`）、`toVo` 赋值（`L683`）及死依赖 `ConsultSessionMapper`（保留 `loadVoLookup` 其余批量查询逻辑）。
      * `backend/src/main/java/com/yuzhua/service/ConsultService.java`：委托 `ConsultPolicy`，适配 `ClientConsultQuery`/`AdminConsultQuery`。
      * `backend/src/main/java/com/yuzhua/service/DoctorScheduleService.java`：委托 `SchedulePolicy`（保留 `saveBatch`）。
      * `backend/src/main/java/com/yuzhua/service/DoctorService.java`：适配 `ClientDoctorQuery`/`AdminDoctorQuery`。
      * `backend/src/main/java/com/yuzhua/service/AdminUserService.java`：`current()` 改返 `AdminProfileVo`。
      * `backend/src/main/java/com/yuzhua/service/SysUserService.java`：移除聚合详情逻辑及对 `PetService`/`AppointmentService` 的构造依赖。
33. **契约、权限、纯策略测试与变异策略更新 (`Create` / `Modify`)**：
    * `backend/src/test/java/com/yuzhua/domain/policy/AppointmentPolicyTest.java` (`Create`), `backend/src/test/java/com/yuzhua/domain/policy/ConsultPolicyTest.java` (`Create`), `backend/src/test/java/com/yuzhua/domain/policy/SchedulePolicyTest.java` (`Create`)：零 Mock 纯单测覆盖全部状态转换、时间窗口、权限与输入边界。
    * `backend/src/test/java/com/yuzhua/contract/OpenApiContractTest.java` (`Modify`)：新增断言禁止非 `GET` 操作用 `query` 传业务写字段、断言所有 `operationId` 唯一且无 `_\d+$` 自动编号后缀。
    * `backend/src/test/java/com/yuzhua/security/EndpointAuthMatrixTest.java` (`Modify`)：同步删除 2 个废弃端点（93 → 91 条操作）并将 7 个写接口 HTTP Method 更新为 `PATCH`。
    * `backend/src/test/java/com/yuzhua/dto/FormValidationAndPatchSemanticsTest.java` (`Modify`)：补齐 4 个新建 `*Form` 的 Bean Validation 正反例单测。
    * `backend/src/test/java/com/yuzhua/it/ConsultWebSocketIT.java` (`Modify`)：将 `ConsultWebSocketIT.java:L139` 的 `PUT /admin/consult/{id}/moderate` + `.param(...)` 断言同步改为 `PATCH` + JSON 请求体。
    * `backend/src/test/java/com/yuzhua/service/AppointmentServiceTest.java` (`Modify`), `backend/src/test/java/com/yuzhua/service/AppointmentStatePropertyTest.java` (`Modify`), `backend/src/test/java/com/yuzhua/service/AdminUserServiceTest.java` (`Modify`), `backend/src/test/java/com/yuzhua/service/SysUserServiceTest.java` (`Modify`)：同步移除 `AppointmentService` 的 `ConsultSessionMapper` 参数、`SysUserService` 的 `PetService`/`AppointmentService` 参数与 `AdminUserService.current()` 返回 `AdminProfileVo` 断言。
    * `.guardrails/mutation-policy.json` (`Modify`)：`java.tier1` 使用仓库相对路径追加 `backend/src/main/java/com/yuzhua/domain/policy/AppointmentPolicy.java`、`backend/src/main/java/com/yuzhua/domain/policy/ConsultPolicy.java`、`backend/src/main/java/com/yuzhua/domain/policy/SchedulePolicy.java`（后端共 4 项，全仓累计 6 项）。
34. **`contracts/openapi.json`** (`Regenerate`) & **`frontend/src/api/schema.d.ts`** (`Regenerate`)
    * **Type / Scope**：Derived Contract Artifacts
    * **Proposed Changes**：运行 `node tools/sync-api-contract.mjs` 重新生成规范化 OpenAPI 与扁平化前端类型。

---

#### Stage 3：前端热点拆分、目录收敛与构建期首屏自动边界

35. **新增前端纯领域规则、共用 Composable 与构建期入口检查 (`Create`)**：
    * `frontend/src/domain/appointmentViewState.ts`：导出纯函数 `deriveAppointmentViewState(appt: AppointmentVo, nowMs: number)` 返回状态展示元数据及 `canCancel` / `canPay` / `canReview` / `hasMedicalRecord` 布尔标记，消除模板与 `computed` 魔数 `0..4`。
    * `frontend/src/composables/useDoctorSchedules.ts`：导出 `useDoctorSchedules(schedules: Ref<ScheduleVo[]>, options?: { doctorStatus?: Ref<number | undefined>; intervalMs?: number })`，薄封装 `src/domain/schedule.ts` 的 `groupSlotsByDate`/`localNow` 与 `src/utils/format.ts` 的 `slotEnded`，维护 60s `nowTick` 并提供统一的 `groupedDays` 与 `isBookable(slot)`（支持 `Booking.vue` 校验 `doctorStatus === 1`）。
    * `frontend/tools/entry-boundary-check.mjs`：导出纯函数 `assertNoForbiddenEntryModules(bundle)`，从 Rollup `OutputBundle` 的 `chunk.isEntry` 递归遍历静态 `chunk.imports` 闭包，断言 `Object.keys(chunk.modules)` 不命中 `/node_modules[\\/](element-plus|@element-plus[\\/]icons-vue|echarts)[\\/]/`。
    * `frontend/tests/appointment-view-state.test.mjs`：覆盖全部预约状态、支付状态、过号与角色动作边界。
36. **拆解 `frontend/src/utils/` 目录与强类型收敛（迁出 8 个文件，保留 14 个工具文件在 `src/utils/`，`Create` / `Delete` / `Modify`）**：
    * 新建目标路径（`src/domain/` 7 个 + `src/realtime/` 1 个，共 8 个 `Create`）：
      * `frontend/src/domain/consultPanelState.ts`（清除弱类型镜像接口，改用 `import type` 自 `frontend/src/api/types.ts` 引入 `ConsultWsServerFrame`）
      * `frontend/src/domain/paymentDeadline.ts`
      * `frontend/src/domain/scheduleFormRules.ts`（通过 `import type` 自 `frontend/src/api/types.ts` 引入强类型）
      * `frontend/src/domain/noticeDraftRules.ts`
      * `frontend/src/domain/allergy.ts`
      * `frontend/src/domain/medicalRecord.ts`
      * `frontend/src/domain/schedule.ts`
      * `frontend/src/realtime/consultSocket.ts`（通过 `import type` 自 `frontend/src/api/types.ts` 引入帧类型）
    * 删除旧路径（8 个 `Delete`）：
      * `frontend/src/utils/consultPanelState.ts`
      * `frontend/src/utils/paymentDeadline.ts`
      * `frontend/src/utils/scheduleFormRules.ts`
      * `frontend/src/utils/noticeDraftRules.ts`
      * `frontend/src/utils/allergy.ts`
      * `frontend/src/utils/medicalRecord.ts`
      * `frontend/src/utils/schedule.ts`
      * `frontend/src/utils/consultSocket.ts`
    * 保留并收敛于 `frontend/src/utils/`（`Modify`，其余 `toast.ts`/`messageBox.ts`/`imageViewer.ts`/`routeProgress.ts` 等 14 个非 Store 工具文件保持原位）：
      * `frontend/src/utils/format.ts`（删除重复 `canPay()`）
      * `frontend/src/utils/dict.ts`（使用 `import type { Schema } from '@/api/types'` 为 12 个存在后端 `CodedEnum` 的映射表 `APPT_STATUS`、`PAY_STATUS`、`CONSULT_TYPE`、`PERIOD`、`SESSION_STATUS`、`MODERATE_STATUS`、`WORK_STATUS`、`REVIEW_STATUS`、`ACCOUNT_STATUS`、`NOTICE_TYPE`、`NOTICE_STATUS`、`CANCEL_BY` 绑定 `Record<Schema<'...'>, ...>` 编译期穷举；其余 6 个无后端枚举表 `CONSULT_MSG_STATUS`、`PET_GENDER`、`USER_GENDER`、`VACCINE`、`DEWORM`、`ONLINE` 保留前端字面量联合类型）
    * 同步更新全部 **24 个调用方文件**的 `import` 路径（`Modify`，全仓静态扫描精确枚举）：
      * 视图与组件（14 个）：`frontend/src/components/ConsultPanel.vue`、`frontend/src/components/MedicalRecordSheet.vue`、`frontend/src/views/admin/ConsultRecords.vue`、`frontend/src/views/admin/ConsultRoom.vue`、`frontend/src/views/admin/MySchedule.vue`、`frontend/src/views/admin/Notices.vue`、`frontend/src/views/admin/Pets.vue`、`frontend/src/views/admin/Schedules.vue`、`frontend/src/views/client/Booking.vue`、`frontend/src/views/client/ConsultRoom.vue`、`frontend/src/views/client/DoctorDetail.vue`、`frontend/src/views/client/MyOrders.vue`、`frontend/src/views/client/MyPets.vue`、`frontend/src/views/client/OrderDetail.vue`
      * 单测与元测试（10 个）：`frontend/tests/allergy.property.test.mjs`、`frontend/tests/allergy.test.mjs`、`frontend/tests/business-rules.test.mjs`、`frontend/tests/consult-governance.test.mjs`、`frontend/tests/consult-send.test.mjs`、`frontend/tests/consult-socket.test.mjs`、`frontend/tests/meta/diff-coverage.test.mjs`、`frontend/tests/mutation-policy.test.mjs`、`frontend/tests/schedule-period.test.mjs`、`frontend/tests/schedule-rules.property.test.mjs`
37. **重构 3 个前端热点大视图 (`Modify`)**：
    * `frontend/src/views/client/OrderDetail.vue`：移除散落状态码 `0..4` 与重复按钮资格 `computed`，改为消费 `deriveAppointmentViewState`。
    * `frontend/src/views/client/DoctorDetail.vue`：移除内置 60s 定时器、分组与可约判定重复逻辑，改为消费 `useDoctorSchedules`。
    * `frontend/src/views/client/Booking.vue`：移除内置 60s 定时器与分组重复逻辑，改为消费 `useDoctorSchedules(schedules, { doctorStatus })` 保留医生在诊状态校验。
38. **构建期首屏边界、Lint/覆盖率/变异策略与文档同步 (`Modify`)**：
    * `frontend/vite.config.ts`：在既有 `elementPlusLayer()` 插件（`vite.config.ts:L39-L62`）追加 `generateBundle(_options, bundle) { assertNoForbiddenEntryModules(bundle) }`。
    * `frontend/tests/meta/bundle-budget.test.mjs`：新增针对 `assertNoForbiddenEntryModules` 的模拟 Rollup `OutputBundle` 负例测试（覆盖直接导入、内联进入口 JS、静态 chunk 传递泄露，及验证含 `@layer element-plus` 的 CSS 资产不误报）。
    * `frontend/eslint.config.js`：删除 4 份手工 `ENTRY_*` 列表及对应规则/ignores 分支（`eslint.config.js:L39-L63,L259-L264,L280-L329` 中的 `ENTRY_*` 分支，保留 `BASE_PATHS`、`MSGBOX_PATH` 于 `src/utils/messageBox.ts` 及跨端隔离规则）；新增 `src/domain/**/*.ts`（禁止导入 `vue`/`element-plus`/`api`/`stores`/`views`/`components`）与 `src/realtime/**/*.ts`（禁止导入 `vue`/`element-plus`/`views`/`components`/`api/user`/`api/admin`）单向依赖规则。
    * `frontend/tests/meta/eslint-rules.test.mjs`：移除已删 `ENTRY_*` 断言，补充 `src/domain/**` 与 `src/realtime/**` 越层导入负例断言。
    * `.github/workflows/ci.yml`（`ci.yml:L126-L129`）、`frontend/package.json`、`tools/check-diff-coverage.mjs`（`check-diff-coverage.mjs:L161` 正则更新为 `/^frontend\/src\/(?:utils|stores|api|domain|realtime|composables)\/.*\.ts$/`）、`frontend/tests/meta/diff-coverage.test.mjs`：保留 `src/stores/**/*.ts` 并同步纳入 `src/domain/**/*.ts`、`src/realtime/**/*.ts`、`src/composables/**/*.ts`。
    * `.guardrails/mutation-policy.json`：更新 `ts.tier1` 为仓库相对路径 `frontend/src/domain/paymentDeadline.ts`、`frontend/src/domain/consultPanelState.ts`，并增补 `frontend/src/domain/appointmentViewState.ts`（至此全仓 7 个核心 `tier1` 变异目标全部就位）。
    * `frontend/AGENTS.md` & `docs/工程规范与门禁说明.md`：同步移除 `ENTRY_COMPONENTS` 手工白名单说明，更新 `src/domain/`、`src/realtime/`、`src/composables/` 分层规范与构建期 `generateBundle` 首屏边界说明。

---

### Verification Plan

全部命令均使用子 shell `(cd ... && ...)` 或 `npm --prefix` 隔离工作目录，防止目录漂移，并按 **Stage 0 → Stage 1 → Stage 2 → Stage 3** 分阶段独立验收。

#### Stage 0 验收检查点（尚未移除旧版注释/基线门禁）

1. **后端编译、全量单测、集成测试与 JaCoCo 报告（需 Docker）**：
   ```bash
   (cd backend && mvn --batch-mode --no-transfer-progress verify)
   ```
   验证通过项：ErrorProne + NullAway `@NullMarked` + Checkstyle + 10/10 ArchUnit 负例 + `OpenApiContractTest` 敏感字段负例 + 精简 `AuthInterceptorTest` + 全站 93 操作 `EndpointAuthMatrixTest` + 10 个真实 MySQL `*IT`（含新建 `MedicalRecordConcurrencyIT`、`ConsultWebSocketIT` 票据握手与 `1008` 断开、`ObservabilityIT` 受控 500 触发 `/api/actuator/prometheus` `status="500"` 样本），并产出 `backend/target/site/jacoco/jacoco.xml`。
2. **前端静态检查、单测、LCOV 报告与生产构建**：
   ```bash
   npm --prefix frontend run verify && npm --prefix frontend run test:lcov-report
   ```
   产出 `frontend/coverage/lcov.info` 并验证 `http.test.mjs`、`consult-socket.test.mjs`、`diff-coverage.test.mjs`（含 `UNTRACKED_IN_COVERAGE` 与纯类型跳过用例）通过。
3. **跨端增量覆盖率、过渡期旧门禁与编排校验**：
   ```bash
   node tools/check-diff-coverage.mjs --lang java --jacoco backend/target/site/jacoco/jacoco.xml --min 80
   node tools/check-diff-coverage.mjs --lang ts --lcov frontend/coverage/lcov.info --min 80
   node tools/comment-audit-baseline.mjs --strict
   node --test .github/scripts/*.test.mjs
   docker compose config --quiet
   ```
   注：Stage 0 期间变异门禁仍沿用旧版 `--baseline .guardrails/mutation-baseline.json`；本阶段合入前不触发生产发布（`deploy.yml` 已改为 `workflow_dispatch` 人工触发，先在生产库跑完 `20261202_add_medical_record_unique_appointment.sql` 后再手动部署）。
4. **独立栈 Compose 启动与浏览器主流程 E2E**：
   ```bash
   # 先确认仓库根目录已配置 .env（含 YUZHUA_MYSQL_ROOT_PASSWORD / YUZHUA_DB_PASSWORD / YUZHUA_JWT_SECRET）
   docker compose up -d --build --wait --wait-timeout 360 \
     && node tools/main_flow_browser.mjs --standalone --base-url http://127.0.0.1:8088 --api-url http://127.0.0.1:8088/api
   docker compose down -v
   ```

#### Stage 1 验收检查点（新控制面、4 工作流与两级自动合入）

1. **根目录跨平台 L1（免 Docker）与 L2（需 Docker）统一验收**：
   ```bash
   npm run check:l1
   npm run check:l2
   ```
   验证 `check:l2` 内部按序完成 `mvn verify` → `frontend verify` + `test:lcov-report` → 双端 `check-diff-coverage.mjs` → 双端 `run-incremental-mutation.mjs --mode enforce`（覆盖 Stage 1 初期 3 个 `tier1` 目标，`>= 70%`）→ `jscpd` → `docker compose config -q`。
2. **独立栈镜像构建、Trivy 镜像扫描与 E2E**：
   ```bash
   docker compose up -d --build --wait --wait-timeout 360 \
     && trivy image --exit-code 1 --severity CRITICAL,HIGH --ignore-unfixed yuzhua-backend:local \
     && trivy image --exit-code 1 --severity CRITICAL,HIGH --ignore-unfixed yuzhua-web:local \
     && node tools/main_flow_browser.mjs --standalone --base-url http://127.0.0.1:8088 --api-url http://127.0.0.1:8088/api
   docker compose down -v
   ```
3. **GitHub 双路径治理与受控生产发布/回滚实测**：
   * 确认 Stage 1 PR 在 4 项必需检查全绿后由 `@chake111` 批准合入，完成 Ruleset 切 `active` 与删除旧版 Branch Protection；
   * 使用 `yuzhua-ai-bot` 验证纯 `docs/**` PR 开启 Auto-Merge 后 `compose-build-and-smoke` 快速短路通过、4 项检查全绿免审批自动合入并删源分支；验证触及 `.github/CODEOWNERS` 的 PR 即使 4 项检查全绿也阻断等待 `@chake111` 审批，且二次推送自动作废旧审批；
   * 推送至 `main` 后确认 `deploy.yml` 仅自动运行 `build` 推镜而不自动发布；通过 `workflow_dispatch` 触发生产发布并经 `@chake111` 审批完成部署与回滚演练（冒烟失败自动恢复 `.last-good-release` 与 `.last-good-compose.yaml` 并复核健康探针，Job 以 `FAILED` 结束）；确认线上触发受控 500 样本后 Prometheus 存在 `status="500"` 且 Grafana `status=~"5.."` 面板查询非 0。

#### Stage 2 验收检查点（高信号契约与纯规则 `Policy`）

1. **契约重生成与静态脚本引用核验**：
   ```bash
   npm run sync:api
   git grep -nE "/admin/consult/.*/read|/admin/record/" tools/ frontend/tests/ || true
   ```
   确认 `contracts/openapi.json`、`frontend/src/api/schema.d.ts` 无漂移，且保留脚本中无已删端点 `POST /admin/consult/{id}/read` 与 `DELETE /admin/record/{id}` 的残留引用。
2. **全量 L2 门禁验收（含 6 个核心 `tier1` 变异目标）**：
   ```bash
   npm run check:l2
   ```
   验证 `OpenApiContractTest`（无写查询参数 + 确定性非编号 `operationId`）、`EndpointAuthMatrixTest`（91 操作，含 7 处 `PATCH`）、`ConsultWebSocketIT`（`PATCH` 处置）、`AppointmentPolicyTest`/`ConsultPolicyTest`/`SchedulePolicyTest` 与 6 个核心目标 `enforce` 变异（`>= 70%`）全部通过。

#### Stage 3 验收检查点（前端热点拆分与构建期首屏边界）

1. **全量 L2 门禁验收（含全部 7 个核心 `tier1` 变异目标与首屏边界）**：
   ```bash
   npm run check:l2
   ```
   验证 `appointment-view-state.test.mjs`、更新后的 `eslint-rules.test.mjs`（含 `src/domain/**`/`src/realtime/**` 依赖边界）、`bundle-budget.test.mjs`（含 `assertNoForbiddenEntryModules` Rollup `OutputBundle` 正反例）、`diff-coverage.test.mjs`（覆盖 `src/{domain,realtime,composables}/**/*.ts`）、生产构建（`vite build` 触发 `generateBundle` 首屏边界校验且 `<= 85 KB gz`）以及全部 7 个核心目标 `enforce` 变异（`>= 70%`）全部通过。
