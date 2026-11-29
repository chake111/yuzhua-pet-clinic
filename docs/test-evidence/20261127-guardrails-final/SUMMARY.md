# 代码质量与工程护栏终期全量验证归档（2026-11-27）

- 验证基线：`9159757464d494b036eac84f51d2931e16873845`（PR `#25` head / `land/pr-0.5`）
- 后端与契约验证提交：`f8de85d72ddf5b2be4631b5d6430b4bdc53ff946`（`stage/pr-5c`）
- 前端与门禁验证提交：`0a77929b3eea6f98fcaa372700f246b57e2ca177`（`stage/pr-5c`，仅拆分 `consult-socket.test.mjs` 并收窄 Stryker 内层单测集，未改 `backend/**` 与 `frontend/src/**`）
- 宿主机运行环境：Windows 11、Temurin `25.0.5.1`（`C:/Users/chake/.jdks/temurin-25`）、Node.js `v22.23.2`、Docker Desktop `29.9.3`、MySQL `8.0.38`（L3 隔离端口 `3307`）

## L1 / L2 门禁实测与耗时对比

| 层级 | 范围 | 命令 | 结果 | 实测耗时 | 原始日志 |
| --- | --- | --- | --- | --- | --- |
| L1 后端 | 单测、ArchUnit 12 规则、注释门禁 5 条、OpenAPI 契约、Checkstyle、ErrorProne/NullAway | `cd backend && mvn --batch-mode --no-transfer-progress test` | Surefire `166/166` 通过，Checkstyle `0` 违规 | `24.845s`（Maven Total time） | [`mvn-test-l1.log`](mvn-test-l1.log) |
| L2 后端 | L1 全部 + 8 个 MySQL `*IT`（Testcontainers）+ JaCoCo + 打包 `yuzhua-server.jar` | `cd backend && mvn --batch-mode --no-transfer-progress verify` | Surefire `166/166`、Failsafe `22/22`（`8` 个 `*IT` 套件），`SlowSqlInterceptor` LINE `21/21`（100% ≥ 95%） | `02:27 min`（Maven Total time） | [`mvn-verify.log`](mvn-verify.log) |
| L1 前端 | 契约一致、`vue-tsc` + `tsc`、样式护栏、全量单测 | `cd frontend && npm run api:check && npm run typecheck && npm run style-guard && npm test` | `72/72` 通过（其中 `node --test` `13.84s`） | `24.27s` | [`fe-l1.log`](fe-l1.log) |
| L2 前端 | L1 全部 + ESLint 10 分层禁导 + `knip` + `test:coverage` + Vite 生产构建 + 预算门禁 | `cd frontend && npm run verify` | `72/72` 通过，`tableDensity.ts` `100/100/100`，`style-guard/index.mjs` `100/96.51/100`；入口关键路径 gzip `75.91 KB`（上限 `85.00 KB`），`/index.html` gzip `1.65 KB`（上限 `14.00 KB`），图片 `29.87 KB`（上限 `50.00 KB`），`.gz` `177` 个 | `236.27s` | [`npm-verify.log`](npm-verify.log) |

## 跨端增量覆盖率、静态治理与编排校验

| 检查项 | 命令 | 结果 | 原始日志 |
| --- | --- | --- | --- |
| Java 增量行覆盖 | `node tools/check-diff-coverage.mjs --lang java --jacoco backend/target/site/jacoco/jacoco.xml --base 9159757 --head HEAD --min 80` | `1038/1251`（`82.97% >= 80%`，排除 `vo`/`dto`/`entity`/`props`/`config`/`package-info.java`） | [`diff-coverage.log`](diff-coverage.log) |
| TS 增量行覆盖 | `node tools/check-diff-coverage.mjs --lang ts --lcov frontend/coverage/lcov.info --base 9159757 --head HEAD --min 80` | `1102/1178`（`93.55% >= 80%`） | [`diff-coverage.log`](diff-coverage.log) |
| 注释基线严格审计 | `node tools/comment-audit-baseline.mjs --strict` | `266` 文件（后端 `175` + 前端 `91`），`nonDoc=202`、`doc=131`、`>35%=0`，`strict violations: 0` | [`comment-audit.log`](comment-audit.log) |
| 跨端重复率检测 | `npx --yes jscpd` | `383` 文件 / `32767` 行，`41` 处克隆，`433` 重复行（`1.32% <= 3%`） | [`jscpd.log`](jscpd.log) |
| CI 脚本单测 | `node --test .github/scripts/*.test.mjs` | `21/21` 通过（`6.40s`） | [`ci-scripts-test.log`](ci-scripts-test.log) |
| Compose 配置校验 | `docker compose config -q` | 退出码 `0` | — |

## 增量变异测试校准（`mode=advisory, min=70%`, `--base 9159757`）

- 后端 PIT（`64` 个目标类模式）：`568/1349` 击杀（`42.11%`），耗时 `86s`，advisory 模式放行。原始日志见 [`mutation-java.log`](mutation-java.log)。
- 前端 Stryker（`27` 个 TS 文件，优化内层单测集为 10 个纯源码单测文件后）：`805/2411` 击杀（`33.39%`，含 `798` Killed + `7` Timeout，`1606` Survived，`0` Errors），执行器耗时 `17m 28s`（总耗时 `1052.61s`）。原始日志见 [`mutation-ts.log`](mutation-ts.log)，分文件汇总见 [`mutation-summary.json`](mutation-summary.json)。
  - 纯逻辑与不变量模块均已达到或接近 70%：`tableDensity.ts` `97.75%`（87/89）、`httpError.ts` `93.10%`（27/29）、`noticeDraftRules.ts` `85.71%`（18/21）、`demoPreset.ts` `79.17%`（38/48）、`paymentDeadline.ts` `73.13%`（49/67）、`idempotencyKey.ts` `71.43%`（5/7）、`scheduleFormRules.ts` `70.93%`（161/227）。
  - 其余低击杀模块主要为 REST 声明层（`src/api/{admin,http,user,common}.ts`）、Pinia store 壳（`src/stores/*.ts`）及 UI 弹窗/字典封装（`toast.ts`、`messageBox.ts`、`deptIcons.ts`、`dict.ts`），现阶段保持 `MUTATION_GATE_MODE=advisory`。

## L3 隔离 QA 栈接口、浏览器 E2E 与 32 张截图基线

运行于隔离实例（`127.0.0.1:3307` `yuzhua_test_20261125` + `127.0.0.1:8082` `yuzhua-server.jar` + `127.0.0.1:5197` Vite），原始日志见 [`l3-e2e.log`](l3-e2e.log)：

1. `tools/dashboard_query_check.mjs`：`DASHBOARD QUERY CHECK PASSED`
2. `tools/schedule_status_check.mjs`：`SCHEDULE STATUS CHECK PASSED`
3. `tools/read_receipt_check.mjs`：`READ RECEIPT CHECK PASSED`
4. `tools/business_rules_check.mjs`：`BUSINESS RULES INTEGRATION PASSED`（含 `NoticeForm.type` 可省略兼容修复后的 `PASS 15 公告新增、编辑和快捷发布共用校验`）
5. `tools/main_flow_browser.mjs`：通过（`UI-login`、`UI-book-pay`、`UI-record-finish-review`、`UI-consult-send-reload-close`，`pageErrors=[]`）
6. `frontend/tests/payment-ticket.browser.mjs`：`PASS 32 payment scenarios: desktop, 390px, 320px/reduced-motion, 320x568/long-error`
7. `tools/screenshots.mjs`：`32/32` 通过，失败 `0`，全部 32 张截图宽高偏差均为 `Δ宽=0, Δ高=0`，无 `pageerror`/`console.error`
