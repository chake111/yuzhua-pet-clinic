# 全栈代码质量、类型契约与防绕过工程护栏体系

## 背景与实测基线

2026-11-23 至 2026-11-24 对仓库全量源码（后端 Java 主源码 122 文件 / 测试 24 文件；前端 JS/Vue 源码 82 文件 / 测试 11 文件）执行词法与复杂度实测，暴露以下结构性短板：

- **注释噪音与缺乏语义校验**：204 个源文件累计 279 条非文档注释（含 7 条行尾 `//`、14 条非 JSDoc `/* */`、4 条 `<template>` `<!-- -->`）与 564 个文档块，5 个后端文件注释占比超过 35%（最高 `TraceIdFilter.java` `43.7%`），并残留 5 处已过时的 `axios` 注释。单纯强制「所有公开符号必写注释」只会诱导 AI 生成复述名称的样板文字，且静态规则无法识别注释与实现的语义漂移或 Prompt Injection。
- **复杂度、死代码与防绕过缺口**：后端 391 个方法中有 3 处超过 60 行、3 处圈复杂度超过 15；前端 243 个顶层函数中有 2 处同时超过 60 行与复杂度 15（`ConsultPanel.vue:onFrame` 81L / CC 42、`http.js:request` 79L / CC 27）。缺少工作流脚本保护与人机身份校验时，拥有分支写权限的 AI 代理可能削弱门禁配置、自建 Issue 刷过 `TODO(#n)` 或自贴放行标签。
- **后端依赖基线老化与架构耦合**：Spring Boot `3.5.16` 免费 OSS 支持周期已于 2026-06-30 到期；20 个 Controller 中 13 个直接暴露 `entity.*`、9 个 VO 耦合 Entity、26 处无类型 `Map<String, Object>`、13 处 `@RequestBody` 缺 `@Valid`、2 处端点缺 `@Operation`、29 处通配符导入、4 条顶层包循环依赖，且后台鉴权拦截器存在 Fail-Open 风险。
- **前端无静态类型且单测正则解析 `.vue`**：82 个源码文件全为纯 JS，API 封装与后端契约脱节，`ConsultPanel.vue` 等通用组件跨端耦合；4 个核心业务单测通过 `readFileSync` + 正则 + `new Function` 执行 10 个 `.vue` 文件与 3 处模板内联表达式，直接切换 `<script setup lang="ts">` 会在 V8 运行时报错。

## 约束边界

- 不改变既有 MySQL 表结构，维持 HTTP REST 与 WebSocket 已消费 JSON 字段名及状态编码兼容（仅剔除原 Entity 误暴露的未消费内部/敏感列，及已确认无消费方读取的 `MessageVisibilityFrame` `hidden=1` 空 `message`）。
- 维持既有 `AGENTS.md` 规矩三锁定的 95% 全局覆盖率对象不变（后端 `SlowSqlInterceptor`、前端 `tools/style-guard/index.mjs` 与 `src/utils/tableDensity.ts`），不强行要求全仓历史代码补齐全局覆盖率。
- 首屏入口关键路径继续守住 `<= 85 KB gz` 预算、原生 `fetch`（零 `axios`）及 32 张 UI 截图基线；不引入 `SpotBugs`、Vitest/Jest 或 `unplugin-auto-import`。
- 遵循 `AGENTS.md` 规矩二，既有 `docs/test-evidence/**` 历史目录、JWT 历史密钥黑名单与 `docs/品牌沿革.md` 旧名记录保持只读。

## 核心决定

### 1. 先前置里程碑 0.5 护栏，再经 Stage 0 Spike 分目录/规则族清零

不采用「在旧代码上长期挂按文件冻结豁免清单」的做法，而是在现存栈先行上线里程碑 0.5（`CODEOWNERS`、前后端复杂度上限 `CC <= 15` / `<= 60` 行、AST/ESLint 注释与测试断言基线、`.guardrails/*` 抑制棘轮、`jscpd` 查重及 `pull_request_target` L2 LLM `advisory` 门禁），并一次性清零 279 条存量非文档注释与 7 处复杂度热点，使后续迁移 PR 自首个提交起即受一致约束。

### 2. 经 Stage 0 Spike 升级至 JDK 25 LTS + Spring Boot 4.1.3，移除 SpotBugs

- 实测锁定 Temurin JDK `25.0.5.1+2-LTS`、Spring Boot `4.1.3`、`mybatis-plus-spring-boot4-starter 3.5.18`、SpringDoc `3.2.0`（OpenAPI `3.1.0`）、Lombok `1.18.48`（`-proc:full` + `lombok.config`）；针对 `jjwt-jackson:0.13.0` 拉入 Jackson 2 的问题，改由 `META-INF/services/io.jsonwebtoken.io.{Serializer,Deserializer}` SPI 桥接 Jackson 3 `JsonMapper`。
- 移除与编译期分析重叠且对 `record` 高频误报 `EI_EXPOSE_REP` 的 `SpotBugs`，建立四项正交后端门禁：`ErrorProne 2.53.0 + NullAway 0.14.4`（`JSpecifyMode=true`, `OnlyNullMarked=true`，提级 11 项高信号 `:ERROR` 检查而不开全局 `-Werror`）、`Checkstyle 14.4.0`、`ArchUnit 1.5.1`（`ARCH-01 ~ ARCH-10` 含字节码谓词反例单测）与 `CommentGuardrailsTest`（`javaparser-core 3.28.2` `LanguageLevel.JAVA_25`）。
- 迁出 `com.yuzhua.props` 与 `com.yuzhua.consult.ws` 网关消除全部 4 条顶层包循环依赖；`AuthInterceptor` 统一收敛为后台 Fail-Closed（未标 `@RequireRole` 一律 403）与全站 `@PublicEndpoint` 单一事实源。

### 3. 后端领域强类型收口与 OpenAPI 3.1 `paths[P][M]` 契约闭环

- 后端收口 15 个 `CodedEnum<C>` 枚举、22 个零 Entity 依赖的不可变 VO `record`（`Entity -> VO` 统一置于各 `*Service` 静态 `toVo`，不设独立装配包）、15 个表单 DTO（`PetForm` / `MedicalRecordForm` 保留类形态以维持 3 个 `@Schema(nullable = true)` 字段的省略 vs 显式 `null` 三态语义）、三态密封 `ApiResult`（`Result<T>` / `OptionalResult<T>` / `EmptyResult`）与 15 个 WebSocket 密封帧。
- 基于 `SPK-03` 实测保留 OpenAPI `3.1.0`（原生表达联合可空与非空 `required` 字段），并在后端 `GlobalOpenApiCustomizer` 补齐 `discriminator.mapping` 以防止 `openapi-typescript 7.13.0` 将帧字面量 `type` 覆盖为 schema 名；前端通过 `import type { paths }` 在编译期推导请求、响应三态解包与 WS 判别联合，构建期完全擦除，零首屏包体开销。

### 4. 前端测试逻辑下沉、可擦除严格 TS 与 ESLint 10 组合式隔离

- 先将 4 个单测正则解析的 10 个 `.vue` 业务逻辑与 3 处模板内联表达式下沉至纯 `.ts` 模块，全部单测改由 Node `>= 22.18.0` 原生 ESM 执行，解除 Vue SFC 迁 TS 的阻塞。
- 启用 `strict`、`noUncheckedIndexedAccess`、`erasableSyntaxOnly`、`verbatimModuleSyntax`、`allowImportingTsExtensions`、`noUnusedLocals`/`noUnusedParameters`；复用 `element-plus/global` 类型声明而不提交 `src/components.d.ts`；通过 `.npmrc` `engine-strict=true` 锁定构建环境。
- 在 ESLint `10.15.0` Flat Config 下使用并集构造器配置 `no-restricted-imports`，避免后段规则覆盖首屏 16 文件与目录隔离边界，并配合 `typescript-eslint 8.74.0`（`projectService: true`）、`eslint-plugin-jsdoc 65.5.3`（`jsdoc/no-types`）与 `knip 5.88.1` 清零死代码；针对 `noUncheckedIndexedAccess` 下 `tableDensity.ts` 索引访问导致的隐式分支，采用显式空值早退与边界单测维持 100% 行/分支/函数覆盖率。

### 5. 反转默认注释治理与 `pull_request_target` 异构三评审阻断门禁

- 取消全量存在性文档注释要求，改为「默认不写 + 高风险白名单限定 Javadoc/JSDoc + 全文件非文档注释仅限 `原因:` / `TODO(#n):` 与显式列举指令」。
- 在 `.github/workflows/comment-quality-gate.yml` 中采用 `pull_request_target`（限定 `branches: [main]`），固定从受保护 `main` 检出 `trusted-base/` 执行脚本与读取密钥，待审 PR 检出至只读 `untrusted-pr/`；分支保护仅注册汇总 job `LLM Comment Gate Verdict` 以拦截 fork PR 因 `skipped` 绕过；三异构模型（`deepseek-flash`、`qwen3.8-flash`、`mimo-v2.6-pro-ultraspeed`）独立盲测后按 `(file, line_overlap ±2)` 执行 `2/3` 多数决，`PROMPT_INJECTION` 零容忍阻断且不可 Override；全部 3 个受控标签统一经 Issue Events API 校验维护者人工身份与非自审边界。

### 6. 增量 Diff 覆盖率（L2 阻断）与增量变异测试（灰度切阻断）

- 维持既有 3 文件 95% 全局覆盖率门禁不变，新增零依赖跨端脚本 `tools/check-diff-coverage.mjs`，解析 `git diff -U0` 并与 JaCoCo XML 或 Node LCOV 相交，要求增量可执行行覆盖率 `>= 80%`（0 可执行增量行短路 `PASS`）。
- 引入后端 PIT（`pitest-maven 1.30.2` + `pitest-junit5-plugin 1.2.3`，`SPK-07` 实测原生兼容 Java 25 classfile `69`）与前端 Stryker（`@stryker-mutator/core 10.1.1`，`frontend/stryker.config.mjs` 增量模式，目标 `>= 70%`），由 CI 变量 `MUTATION_GATE_MODE` 先以 `advisory` 观察校准再切换 `enforce`。

## 否决的替代方案

- **按文件基线冻结存量违例**：短期改动小，但主干遗留违规写法会持续误导后续迭代与 AI 少样本上下文，形成长期双轨债务；改为里程碑 0.5 清零基线后按目录/规则族分 PR 推进。
- **沿用全量存在性 Javadoc/JSDoc 门禁（无 LLM 语义审查）**：强制 60+ 数据载体与透传方法写文档注释会催生大量复述噪声，且词法规则无法识别语义漂移或注入攻击。
- **迁移期自建 `oasdiff` 与全接口 Golden JSON 回放脚手架**：旧契约含裸 Entity 与无类型 `Map`，迁移期必然产生大量预期内变更误报，且与现有 8 个 `*IT`、`tools/*_check.mjs` 与 `OpenApiContractTest` 重复；`oasdiff` 留待新契约稳定后用于常规 PR。
- **跳过 JDK 25 / Spring Boot 4.1 升级或前端保留 JSDoc `checkJs`**：Boot 3.5 已过免费维护期，围绕旧版 Jackson/SpringDoc 定制未来仍需重写；前端 Vue SFC 已依赖 Vite 构建，纯 JSDoc 无法享受 `typescript-eslint` 类型感知规则与 `paths[P][M]` 无运行时端点校验。
- **拆除后端 11 个 Service 对 `ServiceImpl` 的继承或增设 `service.assembler`**：拆 `ServiceImpl` 改动面过大且无必要，保留内部继承并用 `ARCH-02` 拦截外部旁路更稳妥；`toVo` 无跨 Service 复用需求，置于对应 Service 内部即可。

## 已知边界与验证口径

- **协议兼容精确边界**：`MessageVisibilityFrame` 在 `hidden=1` 时由旧 `"message": {}` 调整为 `non_null` 省略空 `message` 字段；经核查 `ConsultPanel.vue` 与 `business_rules_check.mjs` 在 `hidden === 1` 时不读取 `message`，属兼容变更。
- **门禁灰度切换**：`COMMENT_GATE_MODE`（L2 注释门禁）与 `MUTATION_GATE_MODE`（PIT / Stryker 增量变异）均支持先 `advisory` 观察假红率再切换 `enforce`，不以单次试跑替代多 PR 观测。
- **验证分层与环境差异**：本地 L1（`mvn test`、`npm run verify`、`comment-audit-baseline.mjs --strict`、`diff-coverage.test.mjs`）免 Docker 运行；含 8 个 MySQL `*IT` 的 L2 `mvn verify` 依赖 Docker 环境（若宿主机受代理限制无法拉取外网镜像，可复用本地已缓存镜像或在 CI 验证容器重建）。

代码依据：`docs/designs/code-quality-guardrails.md`、`tools/check-diff-coverage.mjs`、`tools/comment-audit-baseline.mjs`、`tools/check-issue-refs.mjs`、`.guardrails/*`、`.github/workflows/comment-quality-gate.yml`、`.github/scripts/*`、`frontend/stryker.config.mjs`、`frontend/eslint.config.js`、`frontend/tests/diff-coverage.test.mjs`、`frontend/tests/eslint-rules.test.mjs`、`frontend/tests/api-schema-check.test.mjs`。
