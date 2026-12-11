# tools

## 校验与契约

| 入口 | 用途 |
| --- | --- |
| `npm run check:l1` / `check:l2` | 通过 `run-check.mjs` 运行根目录校验，按阶段执行测试，遇失败中止。 |
| `npm run sync:api` | 通过 `sync-api-contract.mjs` 从运行的后端生成 OpenAPI JSON 与前端类型。 |
| `check-diff-coverage.mjs` | 使用 JaCoCo XML 与 LCOV 检查当前分支的增量行覆盖率。 |
| `run-incremental-mutation.mjs` | 用 PIT 和 Stryker 校验核心文件的变异分数。 |
| `main_flow_browser.mjs --standalone --base-url http://127.0.0.1:8088` | 在已启动的独立 Compose 栈执行主流程 E2E。 |
| `skeleton_check.mjs` | 验收弱网加载与骨架屏。 |
| `gen_data_model.py` | 从建表脚本生成数据模型文档。 |

本地启动隔离 E2E 栈时，为项目设置独立名称，并分别指定 `YUZHUA_MYSQL_VOLUME` 和 `YUZHUA_UPLOADS_VOLUME`。先用 `docker compose config` 核对实际卷名。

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

# 换前端地址
node tools/screenshots.mjs --base http://127.0.0.1:5197
```

## 压测脚本

| 脚本 | 用途 |
| --- | --- |
| `load/run-load.sh` | 100 VU race/oversell 并发正确性压测，独立 compose 项目 `yuzhuaload`；`EVIDENCE_DIR` 可覆盖 |
| `load/run-steady.sh` | 默认 30 req/s × 3 分钟稳态读混合压测，带 Prometheus/Grafana（`observability` profile），独立项目 `yuzhuaperf` |

两个脚本都会为隔离栈提供测试专用 MySQL/JWT 默认值，并处理 Windows Git Bash 的路径转换；`KEEP=1` 保留栈供检查或截图。
