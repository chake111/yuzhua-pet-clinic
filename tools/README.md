# tools

## 校验与契约

| 入口 | 用途 |
| --- | --- |
| `npm run check:l1` / `check:l2` | 默认两条任务链。支持 `-- --serial` 和 `-- --workers 1\|2\|3`。失败时停止调度，等待已启动步骤退出并汇总耗时。 |
| `npm run check:browser` | 构建前端并使用独立 Vite 预览端口跑支付、设计回归。可传 `-- --only design`、`-- --only payment`、`-- --skip-build` 或 `-- --port 5198 --workers 4`。 |
| `npm run check:diff-cov:ts` / `check:diff-cov:java` | 相对分支共同祖先检查工作区与未跟踪文件。各自重新运行 LCOV 或 Maven verify，参数示例为 `-- --base origin/main`。 |
| `npm run sync:api` | 通过 `sync-api-contract.mjs` 从运行的后端生成 OpenAPI JSON 与前端类型。 |
| `check-diff-coverage.mjs` | 使用 JaCoCo XML 与 LCOV 检查当前分支的增量行覆盖率。 |
| `run-incremental-mutation.mjs` | 用 PIT 和 Stryker 校验核心文件的变异分数。 |
| `npm run check:isolated` | 创建本轮专用 Compose 栈，依次执行截图、弱网、三角色验收和会写入测试数据的主流程。结束后回收专用卷及镜像标签。 |
| `skeleton_check.mjs` | 验收弱网加载与骨架屏。 |
| `gen_data_model.py` | 从建表脚本生成数据模型文档。 |

本地需要 JDK 25、Node.js 22.22.2 以上、可用的 Playwright 和支持 `!override` 的 Docker Compose。隔离栈使用随机项目名、独立数据卷与本机空闲端口。用 `npm run check:isolated -- --compare` 对照单进程与四进程采样，或用 `-- --only screenshots`、`skeleton`、`verify`、`flow` 选择一组。主流程启动前会核验端口、卷挂载及项目归属。

截图对照时固定浏览器日期时间，核对两轮清单、尺寸和页面断言。输出目录中的 `screenshots-compare.json` 记录 PNG 哈希一致数及差异文件名，供逐图复核。采样保存在本地 output 目录。更新文档截图时默认串行。

### 切片开发与终验

先确认接口契约并准备 mock 数据。后端和前端按约定边界推进，每个切片运行相关单测和工作区覆盖率，页面改动同步跑设计回归。功能收口后固定源码，依次执行 L2、浏览器回归和隔离验收。PIT 与 Stryker 分时运行。设置 `FRONTEND_MUTATION_RUNNER=command` 可使用全量业务测试执行器。用 `DIFF_BASE` 指定本地 L2 的比较基线。

### 基准采样

使用安装好依赖的独立副本，固定同一提交、JDK 和 Node 版本。各组输出目录必须是新目录。基准期间避免执行其他重任务。

- `node tools/benchmark-mutation.mjs --repo <基线目录> --sha <完整提交> --expected 789` 交替执行三组四进程对照，逐个比对判定并记录原始 JSON 的 SHA-256。变异目标有变化时按对应提交调整预期数量。
- `node tools/benchmark-mysql.mjs --repo <基线目录> --label M0` 运行原配置。在独立副本应用两个 IT 文件的改动并重新编译后执行 `--label M1` 和 `--label M2 --tmpfs`。脚本核对测试字节码和 46 条用例的身份，保留每轮日志和摘要。补测单轮可使用新标签及 `--rounds 1`。
- 日常 `mvn verify` 由 Testcontainers 使用 tmpfs。Docker 内存受限时可传 `-Dit.mysql.tmpfs=false` 切回磁盘。生产数据库参数保持原值。

### 交付核对

- `npm run release:preflight -- --stage local-handoff --base origin/main` 输出验收提交、改动、代码所有者路径与授权范围。先确认推送和草稿 PR。
- `npm run release:preflight -- --stage pr-watch --pr 123 --interval 10` 将 PR 与启动时本地 HEAD 和 origin/main 比较。可用 `--sha`、`--base` 指定验收提交与主干基线。最长等待一小时，区分检查通过、可转待审和可合并。
- `npm run release:preflight -- --stage deploy-check --sha <完整提交> --host <SSH别名> --deploy-path <绝对路径>` 在获授权后读取生产健康、受管清单、镜像身份和成功主干构建的 release.json。需要已配置信任的 SSH 主机、gh 和完整 Git 历史。信息缺失返回 UNKNOWN，迁移变更或回退返回 MANUAL_REVIEW，均以非零结束。发布仍须独立授权及 production 审批。
- `npm run verify:prod -- --base-url https://yuzhua-petclinic.top --http-only` 运行九项站点探测。获授权的浏览器验收以 `--session-dir <受保护目录>` 替换 `--http-only`，目录内存放 user、doctor、admin 三份同名 Playwright storageState JSON，须保存在仓库外。显式 `--allow-login` 可改用演示入口，登录会更新账号最后登录时间。所有 WebSocket 均拦截，四星评价在本地模拟。仅回环地址支持 `--skip-https-headers`。可用 `--out` 设置报告目录，`--commit` 记录候选 SHA。缺少业务样本标记 PARTIAL。

### 更换品牌图标

按下节准备好截图服务后，运行 `npm run brand:update -- ./new-logo.svg` 即可换标。命令将新图写入唯一源文件 `frontend/src/assets/logo.svg`，并完成全部预览的更新。Vite 将它内联到启动屏，应用、落地页页头和两处页签共用构建后的同一资源地址。演示视频也从这个 SVG 取标志。

直接编辑源文件时，运行 `npm run brand:refresh`，会从当前应用重拍带品牌栏的页面、README 配图和落地页所用页面，再生成五张 WebP、三张落地页预览和视频封面。封面需要 FFmpeg 和中文字体，可用 `YUZHUA_FONT_PATH` 指定。使用生产预览服务时先构建最新前端，再传入 `-- --base http://127.0.0.1:5198`。全部采集成功后，命令才把图片写回仓库。提交源图和生成结果即可。前端快测会核对截图使用的 Logo 版本。

### 截图脚本

`tools/screenshots.mjs` 按 `tools/screenshots.manifest.json` 重拍 `docs/screenshots/` 全部 32 张，自动登录用户端 / 后台 / 医生三种角色，导航到页面后等待稳定选择器，再按 manifest 的 `capture` 模式截图：`viewport` 截首屏、`table` 定位表格或主卡片按基线高度裁切、`full` 保留整页且高度必须与基线一致。退出前校验 PNG 宽/高/DPR、README 引用图高宽比与页面错误。基线于 2026-11-18 重定：旧图 20/21/23/28/29/30/33/41/42 因旧品牌或布局/列宽过期，按当前 UI 完整内容重定；31 因 DPR 取整差 1px。

前置：

1. 临时 MySQL 8.0 实例监听 `127.0.0.1:3307`，使用独立临时 datadir，依次导入 `sql/01_schema.sql`、`sql/02_data.sql`、`tools/screenshots.prepare.sql`；不要连接本机 3306 的业务库。
2. 后端 `backend/target/yuzhua-server.jar` 监听 `8081`，数据源指向上述临时库（`SPRING_DATASOURCE_URL=...:3307/yuzhua`），设置 `JWT_SECRET` 与 `YUZHUA_PAY_TIMEOUT_MINUTES=600`（避免待支付单在拍摄期间被清扫）。
3. 前端 `cd frontend && npm run dev -- --port 5197`，页面地址 `http://127.0.0.1:5197`。
4. Playwright 可用 `PLAYWRIGHT_PACKAGE` 指向已安装的包；浏览器默认 `msedge`，失败回退 chromium。

演示状态由 `tools/screenshots.prepare.sql` 固化：张三待支付到院单（13）、刘恋已接诊且有病历的今日门诊（31）、林若初被 2 条预约引用后停诊的排班（41/42）。文件幂等，可重复执行；其余截图依赖 `02_data.sql` 的历史订单、问诊会话与档案数据。

完整命令顺序：

```bash
# 1. 临时库（3307、独立 datadir；勿连本机 3306）
mysql -h127.0.0.1 -P3307 -uroot < sql/01_schema.sql
mysql -h127.0.0.1 -P3307 -uroot yuzhua < sql/02_data.sql
mysql -h127.0.0.1 -P3307 -uroot yuzhua < tools/screenshots.prepare.sql

# 2. 后端（工作目录 backend；JWT_SECRET 换成至少 32 字节的测试值）
cd backend
SPRING_DATASOURCE_URL='jdbc:mysql://127.0.0.1:3307/yuzhua?useUnicode=true&characterEncoding=utf8&serverTimezone=Asia/Shanghai&useSSL=false&allowPublicKeyRetrieval=true' \
SPRING_DATASOURCE_USERNAME=root SPRING_DATASOURCE_PASSWORD= \
JWT_SECRET='<至少32字节的测试密钥>' \
YUZHUA_UPLOAD_DIR="$PWD/uploads" \
YUZHUA_PAY_TIMEOUT_MINUTES=600 \
java -jar target/yuzhua-server.jar

# 3. 前端（另开终端，仓库根目录）
cd frontend && npm run dev -- --port 5197

# 4. 截图（仓库根目录）
PLAYWRIGHT_PACKAGE='<全局 playwright 包路径>' node tools/screenshots.mjs
```

```bash
# 只列出 32 项并校验 manifest 基线宽度/高度/DPR，不启动浏览器
node tools/screenshots.mjs --dry-run

# 全量重拍
node tools/screenshots.mjs

# 只重拍一张
node tools/screenshots.mjs --only 03-client-home.png

# 并发验证指定页面，报告和图片保存在 output
node tools/screenshots.mjs --workers 4 --only 23-admin-schedule,41-,42- --verify --report output/schedule.json
node tools/screenshots.mjs --verify --failed-from output/schedule.json

# 并发检查弱网，进度条采样单独运行
node tools/skeleton_check.mjs --workers 4 --base-url http://127.0.0.1:5197

# 换前端地址
node tools/screenshots.mjs --base http://127.0.0.1:5197
```

## 压测脚本

| 脚本 | 用途 |
| --- | --- |
| `load/run-load.sh` | 100 VU race/oversell 并发正确性压测，独立 compose 项目 `yuzhuaload`；`EVIDENCE_DIR` 可覆盖 |
| `load/run-steady.sh` | 默认 30 req/s × 3 分钟稳态读混合压测，带 Prometheus/Grafana（`observability` profile），独立项目 `yuzhuaperf` |

两个脚本都会为隔离栈提供测试专用 MySQL/JWT 默认值，并处理 Windows Git Bash 的路径转换；`KEEP=1` 保留栈供检查或截图。
