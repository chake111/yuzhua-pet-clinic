# AGENTS.md

## 单一事实源与不可修改项

- 用户可见品牌在前端从 `frontend/src/brand.ts` 取值，在后端从 `BrandProperties`（`yuzhua.brand.*`）取值，不复制品牌字符串。
- 派生工件不手改，按命令重新生成：
  - OpenAPI 契约（`contracts/openapi.json`）与前端类型（`frontend/src/api/schema.d.ts`）：`node tools/sync-api-contract.mjs`。
  - 页面截图（`docs/screenshots/`）：`node tools/screenshots.mjs`。
- 前后端契约同源：`ConsultWsClientFrame`/`ConsultWsServerFrame` 协议帧共 16 帧，变更须同步重生成前端类型。
- `README.md` 中的实测数字（用例数、覆盖率、QPS、p95、包体）须链向 `docs/test-evidence/**` 原始输出，不写估算值；配置性数值以代码或脚本为准。
- 不修改三类历史记录：`docs/test-evidence/**` 既有日期目录（复跑写新日期目录）、`backend/src/main/java/com/yuzhua/security/JwtUtils.java` 的历史密钥黑名单、`docs/品牌沿革.md` 的旧名记录。
- 新增数据库迁移放 `sql/migrations/YYYYMMDD_*.sql`，并同步更新 `sql/01_schema.sql`；存量部署先跑迁移再上代码。

## 测试、注释与验证分层

- 新增业务规则或修复缺陷时，先写针对不变量与边界的失败单测并跑 L0 确认红灯，再写实现；单测只测基础可用性与复杂不变量，不写凑覆盖率的空壳或透传测试。
- 源码默认不写注释：仅白名单高风险边界写 `<= 16` 行文档注释；普通非显然约束用独立行 `// 原因: ...` 或 `// TODO(#n): ...`，不用行尾注释或 `/* */` 块注释；不通过新增抑制注释或调大 `.guardrails/` 预算绕过门禁（细则见 [`docs/工程规范与门禁说明.md`](docs/工程规范与门禁说明.md)）。
- 浏览器兼容基线以 Baseline 2025（含 iOS Safari 18.3+）为准，优先原生 Web 平台特性（`popover="auto"`、`scrollbar-color`、`:user-invalid`），不引入外部 polyfill。
- 按阶段分层验证，不跨层（完整 L2/L3/L4 流水线见 [`docs/工程规范与门禁说明.md`](docs/工程规范与门禁说明.md) 或对应 skill）：
  - L0（编辑中高频，免 Docker）：在 `backend/` 运行 `mvn test -DexcludedGroups=meta`；在 `frontend/` 运行 `npm run test:fast`。
  - L1（小段收尾，免 Docker）：在 `backend/` 运行 `mvn test [-Dtest=<类>]`；在 `frontend/` 运行 `npm run api:check && npm run typecheck && npm run lint && npm run style-guard && npm run deadcode && npm run test:coverage`（单测文件用 `node --test tests/<文件>.test.mjs`）；编排改动运行 `docker compose config -q`。
  - L2（大改完成或合并前，需 Docker）：依次跑后端 `mvn --batch-mode --no-transfer-progress verify`、前端 `npm run verify` 与 `npm run test:lcov-report`、跨端 diff 覆盖率、增量变异测试、指标聚合、注释基线、`jscpd`、`.github/scripts/*.test.mjs` 与 `docker compose config -q`。
  - L3（动到对应链路或发布前按需）：全量截图、k6 压测、隔离栈 E2E、演示视频导出与离线测试审计。
  - L4（周期定时，不阻塞 PR）：由 `scheduled-quality.yml` 与 `security.yml` 承担 PIT/Stryker nightly、CodeQL 与 trivy image。

## 提交、PR 与协作边界

- 提交信息遵循 Conventional Commits，冒号后的主题须包含中文（`commitlint.config.cjs`）；提交信息不使用 `[skip ci]`（`.github/workflows/deploy.yml` 已配置 `paths-ignore`，附 `[skip ci]` 会跳过 `main` 必需检查导致 PR 无法合入）。
- 创建 PR 须使用 `yuzhua-ai-bot` 账号（`main` 开启了 `enforce_admins=true` 与 `CODEOWNERS` `@chake111` 审核，用 `chake111` 建 PR 会触发自审死锁）。运行 `gh pr create` 前先用 `gh auth status` 核验账号，必要时切到 `yuzhua-ai-bot` 或注入进程级 `GH_TOKEN`；本机未登录时先提示用户，不用 `chake111` 创建。
- 改动涉及外部状态、破坏性操作或扩大既有契约时，先说明影响并获确认再执行。
- 深度规范与排障入口：[`docs/工程规范与门禁说明.md`](docs/工程规范与门禁说明.md)、[`docs/部署步骤.md`](docs/部署步骤.md)、[`docs/adr/`](docs/adr/)；局部规则见 [`frontend/AGENTS.md`](frontend/AGENTS.md)、[`backend/AGENTS.md`](backend/AGENTS.md)、[`deploy/AGENTS.md`](deploy/AGENTS.md)；操作流程见 `.agents/skills/`（`verify-gate`、`create-pr`、`e2e-and-artifacts`、`test-audit`）。
- 新增或改名工作流须先按 [`docs/工程规范与门禁说明.md`](docs/工程规范与门禁说明.md) 第 4 节的 Actions 事件策略核对清单配好放行策略再提 PR。
