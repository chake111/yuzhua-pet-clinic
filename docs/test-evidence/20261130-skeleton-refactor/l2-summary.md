# 全站加载态骨架屏重构 L2 与 L3 验收汇总（2026-11-30）

验证分支：`feat/skeleton-pr5b-admin-other`（聚合 PR 1 ~ PR 5b，基线对比 `main @ 71bf8a7`）

## 1. 全量 L2 门禁结果

| 门禁项 | 命令 / 范围 | 结果 | 关键实测指标 |
| --- | --- | --- | --- |
| 后端全量验证 | `JAVA_HOME=temurin-25 mvn --batch-mode --no-transfer-progress verify` | PASS | 1m48s；Checkstyle 0 违规；ErrorProne/NullAway 通过；ArchUnit + 单测 + 22 个 `*IT` 全通过；JaCoCo 通过 |
| 前端全量验证 | `cd frontend && npm run verify`（原始日志见 `npm-verify.log`） | PASS | `api:check` / `typecheck` / `lint` / `style-guard` / `deadcode` / `test:coverage`（85/85）/ `build` / `bundle-budget` 全通过 |
| 首屏包体预算 | `bundle-budget`（详单见 `bundle-budget-diff.txt`） | PASS | `/index.html` `1.65 KB (1688 B)`；入口关键路径 `76.81 KB (78653 B) / 85.00 KB`（较 `71bf8a7` 基线 `+0.91 KB / +934 B`，余量 `8.19 KB`） |
| 增量 diff 行覆盖（PR 5b） | `check-diff-coverage.mjs --lang ts --base feat/skeleton-pr5a-admin-tables --min 80` | PASS | `0 executable diff lines (short-circuit)` |
| 增量 diff 行覆盖（全链 vs `main`） | `check-diff-coverage.mjs --lang ts --base main --min 80` | PASS | **`140/140 (100.00% >= 80%)`**（`allergy.ts` / `consultPanelState.ts` / `consultSocket.ts` / `loadingPhase.ts` / `routeProgress.ts` 全 100%） |
| 增量变异测试（全链 vs `main`，advisory） | `run-incremental-mutation.mjs --lang ts --base main --mode advisory --min 70` | ADVISORY PASS | 新增 3 模块：`allergy.ts 97.87%`、`loadingPhase.ts 94.74%`、`routeProgress.ts 100.00%`；含存量双大文件总计 `492/912 (53.95%)`（非阻断） |
| 注释基线门禁 | `node tools/comment-audit-baseline.mjs --strict` | PASS | `strict violations: 0`（backend 175 文件 + frontend 97 文件） |
| 跨端查重 | `npx --yes jscpd` | PASS | 总重复率 `1.31%`（43 clones，阈值 `<= 3%`） |
| 工作流脚本单测 | `node --test .github/scripts/comment-gate.test.mjs .github/scripts/localize-dependabot.test.mjs` | PASS | `23/23` 通过 |
| Compose 配置 | `docker compose config -q` | PASS | 0 错误 |
| 全站 `v-loading` 清零 | `git grep -n "v-loading" -- "frontend/src/**/*.vue"` | PASS | `0` 处残留（33/33 数据页已全量迁移） |
| 32 张品牌基线截图 | `node tools/screenshots.mjs`（隔离栈 `3307`/`8081`/`5197`） | PASS | `32/32` 通过，全部 `0px` 宽高偏差（仅 PR 1 按规更新 `07-client-pets.png` 与 `29-admin-pets.png`） |

## 2. L3 生产容器栈弱网自动化验收（`tools/skeleton_check.mjs`）

- 目标栈：`docker compose up -d --build --wait`（`http://127.0.0.1:8088`）
- 对比基线：`docs/test-evidence/20261130-skeleton-baseline/summary.json`（PR 4 改造前于同机生产容器栈采集）
- 原始输出：`docs/test-evidence/20261130-skeleton-refactor/summary.json` 与 `shots/`（15 张截图）

### 4 组确定性硬断言：`4/4 PASS`（`pageErrors = 0`）
1. `staticChromeClickable`: **PASS**（12 个代表页在 `2500ms` API 延迟下静态标题/返回/筛选/主 CTA 可见可点，`.el-loading-mask` 全站 `0` 个）
2. `noFakeEmptyState`: **PASS**（管理端 `/admin/appointments`、`/admin/doctors`、`/admin/pets` 首载无 `共 0 条` 与空态文案泄露且渲染 `.el-table .sk`；双端问诊室 API 延迟与 WebSocket `HISTORY` 帧延迟下均无假空态）
3. `reducedMotionStatic`: **PASS**（`/` 78 个 `.sk`、`/doctors` 60 个 `.sk`、`/admin/appointments` 29 个 `.sk`，在 `prefers-reduced-motion: reduce` 下动画数均为 `0`）
4. `routeProgressBar`: **PASS**（弱网 `280ms / 38.7 KB/s` 下 `active=true, maxOpacity=1, finalOpacity=0`；重叠导航取消 `heldA=37, heldB=7, dropped=false, finalOpacity=0`）

### 量化观测对照（改前基线 vs 改后）

| 页面 | 基线 CLS | 当前 CLS | ΔCLS | 基线 Δ高 px | 当前 Δ高 px | Δ高变化 px | 当前 `.sk` 数 | 当前遮罩数 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/` | 0.0195 | 0.0113 | -0.0082 | 997 | 992 | -5 | 78 | 0 |
| `/doctors` | 0.0529 | 0.0001 | -0.0528 | 2256 | 1784 | -472 | 60 | 0 |
| `/doctor/1` | 0.0764 | 0.0000 | -0.0764 | 1645 | 986 | -659 | 19 | 0 |
| `/book/1` | 0.0524 | 0.0000 | -0.0524 | 901 | 310 | -591 | 16 | 0 |
| `/consult` | 0.0060 | 0.0000 | -0.0060 | 108 | 156 | +48 | 16 | 0 |
| `/me/orders` | 0.0487 | 0.0000 | -0.0487 | 3216 | 2784 | -432 | 27 | 0 |
| `/consult/1` | 0.0460 | 0.0460 | +0.0000 | 0 | 0 | +0 | 11 | 0 |
| `/admin/appointments` | 0.0454 | 0.0042 | -0.0412 | 1590 | 1302 | -288 | 29 | 0 |
| `/admin/doctors` | 0.0587 | 0.0008 | -0.0579 | 1023 | 735 | -288 | 29 | 0 |
| `/admin/pets` | 0.0409 | 0.0005 | -0.0404 | 712 | 472 | -240 | 7 | 0 |
| `/admin/dashboard` | 0.0287 | 0.0004 | -0.0283 | 989 | 19 | -970 | 20 | 0 |
| `/admin/consult/1` | 0.0135 | 0.0135 | +0.0000 | 0 | 0 | +0 | 12 | 0 |

## 3. 演示视频工具链说明

- `tools/demo-video/record.mjs`（PR 4 仅修改 S01/S07 等待条件为真实内容与 `[aria-busy="true"]` 归零）：`node --check tools/demo-video/record.mjs` 语法校验通过。
- `node tools/demo-video/build.mjs --skip-record --stage=keyframes` 在 Node 22 直接执行时遇到既有历史漂移：`tools/demo-video/build.mjs:19` 仍导入 `../../frontend/src/brand.js`（主分支前置 TS 迁移提交 `5ea80f0` 已将之重命名为 `brand.ts`），与本系列重构改动无关，未越界修改。
