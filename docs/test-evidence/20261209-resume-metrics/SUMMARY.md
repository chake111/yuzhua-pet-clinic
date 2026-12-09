# 2026-12-09 简历占位符补数记录

口径：本次未修改任何历史证据目录；能重跑的现场重跑并归档，不能重跑的明确标注为历史归档，不用估算值冒充本次实测。

## 1. 写竞争吞吐 / P95（历史归档，本次未重跑）

- `docs/test-evidence/20261130-load-baseline/summary-oversell.json`：`http_reqs.rate = 97.58 req/s`、`http_req_duration{phase:booking}.p(95) = 877.71 ms`、`booking_rejected = 80`、`booking_unexpected = 0`。
- `docs/test-evidence/20261130-load-baseline/verify.log`：号源终态 `9001/9002` 均 `PASS`。
- 口径说明：这是 k6 隔离栈固定 VU 写竞争场景的**观测吞吐**，不是逐步加压测出的系统极限 QPS；真实峰值 QPS 仍需 Docker 重跑 ramp 场景。

## 2. 租约 / 退号不变量（本次实测）

- `JAVA_HOME=C:/Users/chake/.jdks/temurin-25`，本机默认 JDK 17 会被 enforcer 拒绝。
- `mvn --batch-mode --no-transfer-progress -Dtest=SchedulerLeaseTest,AppointmentSweepTaskTest -DexcludedGroups=meta test`：**Tests run: 9, Failures: 0, Errors: 0**。
- 原始输出：`lease-unit.log`。
- Testcontainers `*IT` 未跑：Docker 守护进程不可用（`environment-blockers.log`）。

## 3. 弱网 LCP / FCP（历史归档，本次未重跑）

- `docs/test-evidence/20261122-cold-start/README.md` 与 `playwright-cdp-checks.json`：CDP `250 ms RTT + 38.7 KB/s + 4x CPU`、禁用缓存、`390×844 @2x`、3 次中位数。
- `/`：`FCP = 1,544 ms`；`LCP(h1.) = 5,336 ms`；业务就绪 TTI = 5,368 ms。
- 口径说明：这是生产构建容器的弱网模拟值，不等于真实公网 5G 采样；本次因 Docker 未运行、Lighthouse 未安装未能重跑。

## 4. WebSocket 重连补投（本次实测）

- 20 轮 `node --test tests/consult-socket.test.mjs tests/consult-send.test.mjs tests/consult-governance.test.mjs`，每轮 0 失败。
- 结果：`20/20 PASS`；原始输出：`ws-reconnect.log`。

## 阻塞项

- Docker Desktop 守护进程未运行：`failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine`。
- Lighthouse 未安装：`npx --no-install lighthouse --version` 无输出。
- 本地 MySQL 在 3306 监听，但不存在 `yuzhua` 库；`sql/01_schema.sql` 含 DROP/CREATE，未在用户确认前创建。
