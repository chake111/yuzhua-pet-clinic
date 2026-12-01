# AGENTS.md

本仓库是「愈爪|宠物医院预约与在线问诊平台」作品集：前端 Vue 3 + TypeScript（`frontend/`），后端 Spring Boot 4.1.3 + JDK 25（`backend/`），MySQL 8（`sql/`），Compose 一键栈（`compose.yaml`），离线契约在 `contracts/openapi.json`，计划、规范、ADR 与证据在 `docs/`。

## 五条规矩

### 规矩一：品牌与标识单一事实源，改名先做映射表

- 用户可见品牌只从 `frontend/src/brand.ts` 与后端 `BrandProperties`（`yuzhua.brand.*`）取值，页面标题、OpenAPI、包描述、README 均引用它，禁止复制字符串。
- 技术标识（包名 `com.yuzhua`、库名 `yuzhua`、前缀 `yuzhua.`、环境变量 `YUZHUA_*`、镜像/卷/Compose 名）变更前，先写「旧→新」映射表、迁移脚本与 `git grep` 白名单。
- 验收：`git grep` 命中仅剩 `docs/品牌沿革.md`「审计说明」所列白名单。（#12 改名曾波及 242 文件与 32 张截图；单点定义才能收敛为「改一处 + 重跑派生工件」）。

### 规矩二：派生工件一条命令再生成，历史证据只增不改

- `docs/screenshots/` 由 `node tools/screenshots.mjs` 按 `tools/screenshots.manifest.json` 重拍，禁止手改。
- `contracts/openapi.json` 由 `mvn test -Dtest=OpenApiContractTest -Dopenapi.update=true` 生成，`frontend/src/api/schema.d.ts` 由 `npm run api:gen` 生成，均锁定 LF 换行，禁止手改。
- README 实测数字（用例数、覆盖率、QPS、p95、构建包体）必须链向 `docs/test-evidence/**` 原始输出（`mvn verify`、`summary-*.json`、`npm-verify.log`），禁写估算值；配置性数值（阈值、端口、超时、种子量）以代码/脚本为准。
- `docs/test-evidence/**` 按日期归档，复跑写入新日期目录，严禁改写旧证据。

### 规矩三：不变量与门禁先于功能落地，验证按五级分层执行（L0–L4）

- 先定不变量再写代码：写接口定幂等（`Idempotency-Key` + `(user_id, idem_key)` 唯一索引）、定时任务定互斥（`scheduler_lease` 数据库租约）、部署定探针与指标出口；门禁与代码同次提交（#9/#10 后补曾引发 30–40 文件跨层返工）。
- 单测与覆盖率：只测基础可用性与复杂不变量（状态机、越权隔离、边界值、写语义、并发兜底），禁写凑数测试。既有全局覆盖率门禁仅卡后端 `SlowSqlInterceptor`（LINE ≥95%，厚 Service 由 `*IT` 覆盖）与前端 `frontend/tools/style-guard/index.mjs`、`src/utils/tableDensity.ts`（行/分支/函数 ≥95%）；PR 增量变更另由 `tools/check-diff-coverage.mjs` 在 L2 卡行覆盖 `>= 80%`（Java 侧排除 `vo`/`entity`/`props` 纯载体包与 `package-info.java`），并配合 `tools/run-incremental-mutation.mjs` 对 `.guardrails/mutation-policy.json` Tier-1 核心模块执行双条件不退化变异棘轮（受 `MUTATION_GATE_MODE` 控制 `advisory -> enforce`，基线见 `.guardrails/mutation-baseline.json`）。
- AI 协作红灯先行 TDD 规程：新增业务规则或修复缺陷时，先编写针对不变量与边界的失败单测（含必要的参数化/属性/蜕变断言），运行 `L0` 确认红灯失败输出，再实现生产代码直至 `L0` 转绿，最后按 `L1 -> L2` 收口；禁止先写实现再照实现补写凑数绿灯测试。
- 定期测试重构触发线：结合 `output/test-metrics/metrics.md`（慢测试 Top 10：单测 `> 2000ms`、集成测试 `> 15000ms` 及 Tier-1 存活变异热点）与 `tools/audit-tests-llm.mjs` 离线多模型交叉审计报告，在阶段迭代后或慢测试持续超阈时，经人类维护者确认处置建议（`KEEP`/`MODIFY`/`REWRITE`/`MERGE`/`DELETE`）后发起重构 PR，并校验 Tier-1 变异棘轮与覆盖率不退化。
- 五级分层验证（按时机执行，不跨层）：
  - **L0 本地修改秒级**（高频触发，免 Docker，目标测试期 `<= 10s`）：后端 `cd backend && mvn test -DexcludedGroups=meta`（跳过 `@Tag("meta")` 全仓元测试）；前端 `cd frontend && npm run test:fast`（仅跑 `tests/*.test.mjs`，跳过 `tests/meta/*.test.mjs`）。
  - **L1 本地轻量局部**（小段收尾跑，免 Docker）：后端 `cd backend && mvn test [-Dtest=<类>]`（自动含 Checkstyle、ErrorProne/NullAway、单测、`ArchUnit` 10 规则、`CommentGuardrailsTest`、`OpenApiContractTest`）；前端 `node --test tests/<文件>.test.mjs` 或 `cd frontend && npm run api:check && npm run typecheck && npm run lint && npm run style-guard && npm run deadcode && npm run test:coverage`；单页 UI `node tools/screenshots.mjs --only <图>|--dry-run`；视频 `node tools/demo-video/build.mjs --dry-run|--skip-record --stage=keyframes`；编排 `docker compose config -q`。（仅 `*IT` 覆盖的并发/幂等/支付/WS 改动可按需跑 `mvn test-compile failsafe:integration-test failsafe:verify -Dit.test=<IT类>`）。
  - **L2 合并前门禁**（大改完成或合并前统一跑）：
    ```bash
    cd backend && mvn --batch-mode --no-transfer-progress verify   # 需 Docker
    cd frontend && npm run verify
    node tools/check-diff-coverage.mjs --lang java --jacoco backend/target/site/jacoco/jacoco.xml --min 80
    node tools/check-diff-coverage.mjs --lang ts --lcov frontend/coverage/lcov.info --min 80
    node tools/run-incremental-mutation.mjs --lang java --scope pr --policy .guardrails/mutation-policy.json --baseline .guardrails/mutation-baseline.json --mode advisory --report-out output/test-metrics/java-mutation.json
    node tools/run-incremental-mutation.mjs --lang ts --scope pr --policy .guardrails/mutation-policy.json --baseline .guardrails/mutation-baseline.json --mode advisory --report-out output/test-metrics/ts-mutation.json
    node tools/collect-test-metrics.mjs --lang all --out-dir output/test-metrics --policy .guardrails/mutation-policy.json --baseline .guardrails/mutation-baseline.json
    node tools/comment-audit-baseline.mjs --strict
    npx --yes jscpd
    npm ci --prefix .github/scripts --ignore-scripts && node --test .github/scripts/*.test.mjs
    docker compose config -q
    ```
    （PR CI 同步执行 `ci.yml` 静态浏览器回归 `payment-ticket.browser.mjs`、`docker.yml` 条件触发 `main_flow_browser.mjs --standalone` 与 `security.yml` `trivy fs` 扫描；前端单测与 LCOV/JUnit 可用单次多 reporter `node --test` 生成。）涉及多页/全局 UI 变更另跑全量 `node tools/screenshots.mjs`。
  - **L3 按需手动隔离专项**（动到对应链路、定期重构或发布前显式触发）：`node tools/demo-video/build.mjs` 全量导出；`tools/load/run-load.sh` / `run-steady.sh` k6 压测；`tools/main_flow_browser.mjs` / `tools/main_flow_check.mjs --config` / `tools/skeleton_check.mjs` / `frontend/tests/payment-ticket.browser.mjs` / `tools/*_check.mjs` 隔离栈回归；`docker compose up -d --build --wait` 全栈重建 smoke；`node tools/audit-tests-llm.mjs --files <paths...> [--metrics output/test-metrics/metrics.json] [--out-dir output/test-audit] [--dry-run]` 离线多模型测试工程交叉审计（只读产出报告供人工确认）。
  - **L4 周期定时重型回归**（`.github/workflows/scheduled-quality.yml` 每周日 `03:00 UTC` + `.github/workflows/security.yml` CodeQL 与每周日 `02:30 UTC`，不阻塞 PR）：并行跑全量 `mvn verify` + PIT `--scope nightly`、前端全量校验 + Stryker `--scope nightly`、Compose 全量 E2E（`main_flow_browser.mjs --standalone` + `skeleton_check.mjs`）+ `trivy image`，汇聚产出 `metrics.json`/`metrics.md`；主干 `push` 与周级执行 CodeQL。

任务派发约束（整段复制进任务说明）：

> 执行时机：编辑中按需跑 L0（免 Docker 秒级）；小段改动收尾跑一次 L1（免 Docker，不每改两行就跑）；大批量调整完成或合并前统一跑一次 L2；L3 仅在动到对应链路或发布前显式触发；L4 由周期工作流承担。不跨层：L0/L1 不跑 `mvn verify`、全量截图与压测；合并前不跳过 L2。单测只测基础可用性与复杂不变量，禁止为凑覆盖率补逐字段赋值、空查询或简单透传测试；既有全量覆盖率门禁对象仅 `SlowSqlInterceptor`（后端 LINE 95%）与前端两个文件（`frontend/tools/style-guard/index.mjs`、`src/utils/tableDensity.ts`，行/分支/函数 95%），PR 增量 diff 覆盖率另按 `check-diff-coverage.mjs` 卡 80%。

### 规矩四：首屏冷启动与跨海弱网交付预算（#21 / #23 踩坑沉淀）

- **桶模块隔离（首屏零组件库/Axios 静态导入）**：Rollup 按「文件（Module）」粒度分包——首屏只要从单文件桶 `@element-plus/icons-vue`（`dist/index.mjs`）或 `element-plus` 导入 1 个符号，就会把全站共用图标（44 KB）、`lodash-es`（84 KB）、`@popperjs/core`、`@ctrl/tinycolor`、`@vueuse` 吸进入口 chunk。首屏直达路径 20 个文件（`main.ts`、`App.vue`、`router/index.ts`、`api/http.ts`、`ClientLayout.vue`、`Home.vue`、`client/Login.vue`、`admin/Login.vue`、`LoginForm.vue`、`LoginScene.vue`、`DoctorCard.vue`、`DoctorCardSkeleton.vue`、`LoadFailure.vue`、`DeptIcon.vue`、`StatusChip.vue`、`EntryIcon.vue`、`RouteProgressBar.vue`、`utils/toast.ts`、`utils/routeProgress.ts`、`utils/loadingPhase.ts`，已由 `eslint.config.js` `no-restricted-imports` 锁死）严禁导入 `element-plus`、`@element-plus/icons-vue` 与 `axios`；首屏图标用 `EntryIcon.vue`、提示用 `toast.ts`、请求用原生 `fetch` + `AbortController`（`try/finally` 清超时定时器）。
- **CSS `@layer` 锁定与默认中文替换**：按需拆包后异步路由 CSS 晚于 `main.css` 注入 `<head>`，由 `vite.config.ts` 的 `elementPlusLayer()` 将 `theme-chalk/*.css` 与首屏 `entry-el.css` 包入 `@layer element-plus`，保证未分层的 `main.css` / `admin.css` / `scoped` 恒定优先；构建与 `optimizeDeps` 期将 `element-plus/es/locale/lang/en.mjs` 直接替换为 `zh-cn.mjs`（非首屏 `ElMessageBox` 统一走 `src/utils/messageBox.ts` 兜底中文按钮），免除 `App.vue` 挂载 `<el-config-provider>`。
- **原生控件 DOM 契约对齐**：首屏原生标签保持 Element Plus 同名 `.el-*` 类名与层级，`unplugin-vue-components` 仅扫描 `<el-*>` 组件标签故不触发组件打包，同时零像素偏差复用既有 `:deep(.el-*)` 样式与 32 张截图尺寸基线（如 `/admin/login` `440×572 @2x` 整页高度严格 `1510px`）。
- **消除串行瀑布与 `/demo` 两阶段带宽隔离预热**：`index.html`（≤14 KB gz）内置非交互加载壳并在 `<head>` 并发预拉 `/api/client/catalog/home`；`ClientLayout`、`Home`、`client/Login`、`admin/Login` 静态并入首包（入口 JS+CSS 门禁 `ENTRY_GZIP_MAX ≤ 85 KB` gz、实测 `75.5 KB` gz，单图 `≤ 50 KB`）。`/demo` 第二屏截图必须用 `data-src` 延后（防 Chromium 弱网下将 `loading="lazy"` 阈值扩至 `2500px` 抢跑 45 KB 配图），预热队列第一阶段仅由阻塞型 `.js/.css`（显式 `mode: 'cors', credentials: 'same-origin'` 对齐 `<script type="module" crossorigin>` 缓存键）独占带宽落盘，第二阶段再加载图片。
- **传输层与本地弱网仿真**：`postbuild-assets.mjs` 构建期生成 `.gz` + 容器 `gzip_static on`；`/assets/` 与 `/uploads/<uuid>` 设 `max-age=31536000, immutable`（`/uploads/seed/**` 设 `86400`）；跨海源站宿主机开启 `tcp_congestion_control=bbr` + `default_qdisc=fq`；弱网相关改动上线前用生产构建产物 + CDP 限速（`250–300ms` RTT、`10/22/38.7 KB/s`）核验请求时间线。
- **浏览器兼容基线**：以 Baseline 2025（含 iOS Safari 18.3+）为统一浏览器支持基线，优先采用原生 Web 平台特性（如 `popover="auto"`、`scrollbar-color` 与 `:user-invalid`），不引入外部 polyfill。

### 规矩五：注释规范、类型契约、复杂度与防绕过门禁

- **默认不写注释 + 高风险白名单 + 语义门禁**：默认零注释；仅白名单高风险边界（事务/锁/安全/WS/公共基础入口等）允许并强制写 `<= 16` 行文档注释；非文档行注释必须以 `// 原因:` 或 `// TODO(#n):` 开头（禁用行尾注释、`/* */` 块注释、死代码、变更叙述与无编号 TODO），注释密度 `<= 35%`；L2 另有 `.github/workflows/comment-quality-gate.yml` 异构三评审语义审查。
- **前后端强类型与契约同源**：后端全包 `@NullMarked` + NullAway `JSpecifyMode=true` + ErrorProne `:ERROR` + `ArchUnit` 10 规则（`ApiResult` 三态密封信封、`ConsultWsClientFrame`/`ConsultWsServerFrame` 16 帧、零 Entity/Map 暴露）；前端严格 TS（`erasableSyntaxOnly`、`verbatimModuleSyntax`、`noUncheckedIndexedAccess`）+ `paths[P][M]` 零运行时推导 + ESLint 10 分层禁导并集 + `knip` 死代码清理。
- **复杂度上限与跨端查重**：圈复杂度 `<= 15`、函数/方法有效行数 `<= 60`、嵌套深度后端 `<= 2` / 前端 `<= 3`、参数个数后端 `<= 6`（排除 `record`）/ 前端 `<= 5`；`jscpd` 跨端重复率 `<= 3%`。
- **受控标签与抑制棘轮**：`.guardrails/suppression-budget.json` 只减不增；受保护配置文件与门禁脚本受 `.github/CODEOWNERS` 保护；`comment-gate:override`、`guardrail:tracked`、`guardrail:budget-approved` 由 `.github/scripts/verify-label-actor.mjs` 校验人类维护者身份。细则见 [`docs/工程规范与门禁说明.md`](docs/工程规范与门禁说明.md)。

## 仓库约定

- **主动遵循工程最佳实践并收口缺口**：改代码、配工作流或提交前，主动核对上游机制与相邻配置——遇到靠人工记忆的临时绕过（如手写 `[skip ci]`），顺手补齐结构性约束（如 `paths-ignore`、ESLint 禁导、包体预算或本地仿真验证）；改动涉及外部状态、破坏性操作或扩大既有契约时，先交代影响并确认再动手。
- 提交信息用 Conventional Commits，主题必须含中文（`commitlint.config.cjs`）；PR 审查用中文、按严重级别（`.pr_agent.toml`）。
- **创建 PR 必须使用受限 Bot 账号（`yuzhua-ai-bot`）**：`main` 开启了 `enforce_admins=true`、`required_approving_review_count=1` 与 `require_code_owner_reviews=true`（`.github/CODEOWNERS` 为 `@chake111`），由人类维护者 `chake111` 自建 PR 会触发自审死锁。执行 `gh pr create` 前须用 `gh auth status` 核验当前激活账号为 `yuzhua-ai-bot`（必要时 `gh auth switch --user yuzhua-ai-bot` 切换，或单条命令内经 `gh auth token --user yuzhua-ai-bot` 注入进程级 `GH_TOKEN`）；若本机未登录 `yuzhua-ai-bot` 应先提示，禁止直接用 `chake111` 创建 PR。
- 纯文档、截图与本地工具脚本变更不触发线上重部署：`.github/workflows/deploy.yml` 已通过 `paths-ignore` 排除 `docs/**`、`*.md`、`tools/**`、`deploy/demo/agent-shots/**` 等非镜像构建路径；**凡经 PR 合入 `main` 的提交（含纯文档）严禁附 `[skip ci]`**（否则跳过 `main` 必需检查 `backend` / `frontend` 导致无法合入），`[skip ci]` 仅适用于无必需状态检查的直推场景。
- 新增迁移放 `sql/migrations/YYYYMMDD_*.sql`，同步更新 `sql/01_schema.sql`；存量部署先跑迁移再上代码。
- 不改历史证据、JWT 历史密钥黑名单与 `docs/品牌沿革.md` 的旧名记录。
- 部署与排障入口：`compose.yaml`、`deploy/nginx/default.conf`、`docs/部署步骤.md`、`docs/工程规范与门禁说明.md`、`docs/adr/0012-frontend-cold-start-and-asset-delivery.md`、`docs/adr/0013-code-quality-types-and-architecture-guardrails.md`。
