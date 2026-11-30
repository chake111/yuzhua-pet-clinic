# 测试工程体系改造全量集成与基线校准归档（2026-11-30）

- 集成基准基线：`main @ d63a9e0` -> 集成分支 `swarm-integrator-96712289 @ 849237d`（基线校准锁定提交 `adb36b7`）
- 宿主机运行环境：Windows 11、Temurin `25`（`C:\Users\chake\.jdks\temurin-25`）、Node.js `v22.23.2`、Docker Desktop（隔离项目 `yuzhuae2e`，端口 `18088`）

## L0 / L1 / L2 分层验证实测

| 层级 | 范围 | 命令 | 结果 | 实测耗时 / 关键指标 | 原始证据 |
| --- | --- | --- | --- | --- | --- |
| L0 后端 | 跳过 `@Tag("meta")` 元测试 | `cd backend && mvn --batch-mode --no-transfer-progress test -DexcludedGroups=meta` | Surefire `1191/1191` 通过 | `20.285s`（Maven Total time；Wall `21.39s`） | — |
| L0 前端 | `tests/*.test.mjs`（跳过 `tests/meta/`） | `cd frontend && npm run test:fast` | `123/123` 通过 | `1.476s`（node test；Wall `2.09s`） | — |
| L2 后端 | Checkstyle + ErrorProne/NullAway + 全部单测/属性/元测试 + 9 个 `*IT` + JaCoCo | `cd backend && mvn --batch-mode --no-transfer-progress verify` | Surefire `1209/1209`、Failsafe `26/26`（含 `ConsultWebSocketIT` `4/4`）、`SlowSqlInterceptor` 行覆盖 `100.00%` | `02:07 min` | [`mvn-verify.log`](mvn-verify.log) |
| L2 前端 | `api:check`、`typecheck`、`lint`、`style-guard`、`deadcode`、`test:coverage`、`build`、`bundle-budget` + 单次多 reporter `test:lcov-report` | `cd frontend && npm run test:lcov-report && npm run verify` | `151/151` 通过，`tableDensity.ts` `100/100/100`，`style-guard/index.mjs` `100/96.51/100`；入口关键路径 gzip `76.81 KB / 85.00 KB`（`/index.html` `1.65 KB`） | `test:coverage` `38.65s`，`vite build` `12.98s` | [`npm-verify.log`](npm-verify.log) |
| 门禁脚本 | `.github/scripts/*.test.mjs` | `npm ci --prefix .github/scripts --ignore-scripts && node --test .github/scripts/*.test.mjs` | `28/28` 通过 | `6.09s` | — |
| 演示联检 | `demo-video` 品牌与分镜校验 | `node tools/demo-video/build.mjs --dry-run` | 8 镜头 `58s / 58s`，品牌 `frontend/src/brand.ts` | 退出码 `0` | — |

## 增量覆盖率、双条件变异基线（40 个 Tier-1 模块）与静态治理

| 检查项 | 命令 | 结果 | 原始证据 |
| --- | --- | --- | --- |
| Java 增量行覆盖 | `node tools/check-diff-coverage.mjs --lang java --jacoco backend/target/site/jacoco/jacoco.xml --base d63a9e0 --min 80` | `0` 可执行增量行（短路 PASS） | — |
| TS 增量行覆盖 | `node tools/check-diff-coverage.mjs --lang ts --lcov frontend/coverage/lcov.info --base d63a9e0 --min 80` | `4/4`（`100.00% >= 80%`，`frontend/src/api/http.ts`） | — |
| Java PIT 校准（`scope=nightly`） | `node tools/run-incremental-mutation.mjs --lang java --scope nightly ... --mode advisory` | 全量 59 模块 `781/1361`（`57.38%`）；29 个 Tier-1 模块全部 `>= 71.15%`（`tier1Failed=[]`） | [`java-mutation-calibrated.json`](java-mutation-calibrated.json) |
| TS Stryker 校准（Tier-1） | `cd frontend && npx stryker run` | 11 个 Tier-1 模块全部 `>= 71.42%`，汇总 `670/785`（`85.35%`，`survived=115`，耗时 `804.33s`） | [`ts-mutation-calibrated.json`](ts-mutation-calibrated.json) |
| Java PR 棘轮（`--mode enforce`） | `node tools/run-incremental-mutation.mjs --lang java --base d63a9e0 --scope pr ... --mode enforce` | `0` 目标模块（短路 PASS） | — |
| TS PR 棘轮（`--mode enforce`） | `node tools/run-incremental-mutation.mjs --lang ts --base d63a9e0 --scope pr ... --mode enforce` | `http.ts` `180/203`（`88.66%` >= `88.66%`），整份增量缓存校验 `670/785`（`85.35%`），耗时 `11.89s`（`<= 180s`） | — |
| 测试可观测性聚合 | `node tools/collect-test-metrics.mjs --lang all ...` | 3 个测试套件（`java-unit` `1209`、`java-it` `26`、`ts-unit` `151`），86 个模块，40 个 Tier-1 均 `Delta 0.00%`，`zeroCoverageTier1=[]` | [`metrics.md`](metrics.md) / [`metrics.json`](metrics.json) |
| 多模型审计 Dry-Run | `node tools/audit-tests-llm.mjs --dry-run --files frontend/tests/http.test.mjs --metrics output/test-metrics/metrics.json` | 1 文件、7 切片、无网络调用退出码 `0` | — |
| 注释基线严格审计 | `node tools/comment-audit-baseline.mjs --strict` | `272` 文件（后端 `175` + 前端 `97`），`nonDoc=205`、`doc=132`、`>35%=0`，`strict violations: 0` | — |
| 跨端重复率检测 | `npx --yes jscpd` | `397` 文件 / `34802` 行，`43` 克隆，`456` 重复行（`1.31% <= 3%`） | — |
| `fast-check` 生产零打包 | 检索 `frontend/src/**` 与 `frontend/dist/assets/**` | `FAST_CHECK_SRC=0`、`FAST_CHECK_DIST_ASSETS=0` | — |
| Compose 配置校验 | 注入临时校验变量运行 `docker compose config -q` | 退出码 `0` | — |

## 浏览器 E2E 与弱网骨架回归（`e2e.log`）

1. `node frontend/tests/payment-ticket.browser.mjs --base-url http://127.0.0.1:4173`（静态 `dist` 预览）：`PASS 32 payment scenarios: desktop, 390px, 320px/reduced-motion, 320x568/long-error`。
2. `node tools/main_flow_browser.mjs --standalone --base-url http://127.0.0.1:18088 --api-url http://127.0.0.1:18088/api`（隔离栈 `yuzhuae2e`）：`UI-login`、`UI-book-pay`、`UI-record-finish-review`、`UI-consult-send-reload-close` 全通过，`pageErrors=[]`。
3. `node tools/skeleton_check.mjs --base-url http://127.0.0.1:18088`（隔离栈 `yuzhuae2e`）：硬断言 `4/4` 通过（`staticChromeClickable`、`noFakeEmptyState`、`reducedMotionStatic`、`routeProgressBar`），`pageErrors=0`。
4. 隔离栈结束后已通过 `docker compose -p yuzhuae2e ... down -v` 全量回收容器、网络与独立卷，宿主机既有 `yuzhua-*` 容器未受影响。
