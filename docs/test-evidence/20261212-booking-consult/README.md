# 挂号并发与双节点问诊验证记录

2026-12-12 在 Windows 本地使用 JDK 25、Node 22.23.2、Docker MySQL 8.4 和 Redis 7，数据均来自初始化 SQL 与脚本生成的模拟记录。

## 挂号并发与故障降级

执行 `node tools/load/compare-booking.mjs` 可在仓库根目录离线复核 [关闭预扣](booking-off.jsonl)、[开启预扣](booking-on.jsonl) 和 [Redis 暂停](booking-degraded.jsonl) 的逐轮结果。脚本检查轮次、请求量、响应分类、唯一订单、幂等键、队号和余量，再计算每组成功请求 P95 的中位数。表内时间单位为毫秒。

| 场景 | 关闭预扣，5 轮 | 开启预扣，5 轮 | 相对变化 | 开启预扣且 Redis 暂停，1 轮 |
|---|---:|---:|---:|---:|
| 100 抢 100 | 4652 | 3701 | -20.4% | 6431 |
| 100 抢 20 | 1256 | 1192 | -5.1% | 1855 |
| 500 抢 20 | 1291 | 864 | -33.1% | 2553 |
| 两节点同键 100 抢最后 1 号 | 591 | 607 | +2.7% | 1644 |
| 两节点 100 抢 20 | 1162 | 1262 | +8.6% | 1449 |
| 两节点 50 抢 20，同时读科室 50 次 | 1256 | 742 | -40.9% | 1514 |

正式 60 批共 9500 次预约提交、500 次科室读取。每个配置先预热 10 个号，预热行的 `round` 为 0。每批新建独立排班，使用同一模拟用户和不同宠物，末号组重复提交完全相同的请求。脚本另从第二节点按原幂等键恢复一个成功订单并核对 ID。

60 批正式样本和 6 批故障样本均通过。最后一个号的 100 次响应在每轮都指向同一单。其他场景的成功数和不同订单数都等于容量，失败响应均为余号不足。每批 MySQL 余量为零，订单、幂等键和不同队号数与容量相同。样本中观察到 0 次超卖、0 次误满、0 次重复扣号。

耗时从客户端发起 HTTP 请求计至完成 JSON 解析。P95、P99 使用每批成功请求的最近秩，`elapsedMs` 包含失败请求和混合场景中的读取。分组 P95 最大退化 8.6%，在本轮 10% 阈值内。各配置按先关后开顺序在同一台共享机器上执行，存在预热和资源竞争影响。单实例默认关闭预扣，双节点验证默认开启。上线前应在目标环境复跑。

### 复现实验

- 压测使用同一份本地 JAR，预扣和同键协调实现见 `818757f`，JAR 的 SHA-256 为 `68DC3E7C2AFBC680081956C9A477FAC60AC92F46114A7443310CEC9A8320C060`。两个进程分别设置 `-XX:ActiveProcessorCount=3 -XX:TieredStopAtLevel=1 -Xms72m -Xmx360m`，每个 Tomcat 线程上限 72，Hikari 连接池上限 16、最少空闲 2。
- 准备专用临时容器 `yz-v5-c-db` 与 `yz-v5-c-cache`，只向回环地址开放 13473 和 16473，分别映射 MySQL 3306 与 Redis 6379。MySQL 时区为 Asia/Shanghai，`innodb_flush_log_at_trx_commit=1`，`max_connections=130`。导入仓库初始化及种子 SQL，为脚本设置容器临时 `MYSQL_PWD`，后端使用相同数据库和 JWT 密钥。
- 后端设置 `YUZHUA_REDIS_ENABLED=true`、`SPRING_DATA_REDIS_HOST=127.0.0.1`、`SPRING_DATA_REDIS_PORT=16473`、`SERVER_ADDRESS=127.0.0.1`，限流、支付网关、MQ、对象存储开关均关闭。仅在本地压测中关闭限流以直达抢号逻辑。
- 每组运行 `node tools/load/booking-load.mjs`，将标准输出按 UTF-8 保存至独立目录，依次命名为 `booking-off.jsonl`、`booking-on.jsonl`、`booking-degraded.jsonl`。后端 `YUZHUA_BOOKING_PREDEDUCT=false` 对应脚本 `PROFILE=off`、`TEST_PORTS=18471,18472`，开启后对应 `PROFILE=on`、`TEST_PORTS=18473,18474`，两组均 `ROUNDS=5`。端口环境变量只决定请求发往哪两个本地节点。
- 仅对上述专用 Redis 容器执行暂停实验，保留开启预扣的双节点，设置 `PROFILE=degraded` 和 `ROUNDS=1`，使用 `finally` 恢复该容器。执行 `node tools/load/compare-booking.mjs <独立目录>` 核对结果。

## 权限、重连和原单恢复

| 入口 | 操作和观察到的结果 |
|---|---|
| `node tools/load/consult-regression.mjs` | 宠主和医生分别连两节点。接诊、文字、图片、已读和建议均跨节点到达。同发送 ID 重试得到原消息，数据库共 1 行。结束问诊后隐藏图片，旧连接收到处置，新连接历史排除该图。异地登录替换旧连接，旧连接退出后新连接仍能收心跳。管理员处置后宠主查询返回 404。|
| 同一脚本的转诊步骤 | 关联预约后本人可按原键查单，另一用户查不到。脚本用专用 SQL 构造接诊状态并查看获授权小结，撤销后结果为空。付款、报到和 24 小时边界另由 RedisBookingIT 覆盖。|
| `node tools/load/demo-websocket.mjs` | 双节点开启 `YUZHUA_DEMO_ENABLED=true`，`TEST_PORTS=18475,18476`。无 Cookie、令牌和空间不符、订阅其他空间会话都被拒绝。脚本断开专用 Redis 的 Pub/Sub 客户端，两个连接均收到 resync，重连后 MySQL 历史中目标消息各出现 1 次。禁用医生账号后心跳触发断连，宠主仍能结束问诊。重置空间后该空间旧连接关闭，另一空间正常心跳。|
| `node tools/load/booking-recovery.mjs` | 本地 Vite 使用 `BROWSER=none`、`VITE_BACKEND=http://127.0.0.1:18474`、端口 15473。无头浏览器验证预约和问诊切换宠物后草稿分离、授权重置。真实写单后丢弃响应，页面立即核对，切换医生和刷新后仍恢复原单，最后取消未付款订单。|
| `RedisBookingIT`、`ConsultWebSocketIT` | JDK 25 与 Testcontainers 独立 MySQL、Redis 分两次执行 16 项，16 项通过。涵盖迟到补偿、重复补偿、提交未知、取消失效、连接代次、授权小结、问诊实时消息及处置。未付款、仅付款未报到、已撤销和接诊达 24 小时均读不到小结。|

在 `backend` 目录运行 `mvn "-Dit.test=RedisBookingIT,ConsultWebSocketIT" test-compile failsafe:integration-test failsafe:verify` 可复跑两组集成测试。上述脚本会创建专用测试数据，演示脚本还会修改模拟医生状态并断开专用 Redis 的订阅连接。

## 集成主流程

在集成版本 `5c518d8` 使用独立 Compose 项目 `yz-check-c5c0000000000001` 和专属数据卷，后端本地镜像 ID 为 `c8365d42a9a9`，前端为 `e7c13a995388`。设置 `COMPOSE_PROJECT_NAME` 后运行 `node tools/main_flow_browser.mjs --standalone --base-url http://127.0.0.1:15478`。无头浏览器通过登录、用户菜单、预约及模拟付款，随后通过 API 报到，继续在界面接诊、保存病历、完成就诊和评价。问诊发送、刷新、建议跳转参数核对及结束流程均通过，页面异常列表为空。

该流程验证本地模拟付款与报到、接诊的衔接。独立支付网关的异步回调和退费由交易专项测试覆盖。

## 演示额度与转发头

限流开启后，登录、上传和预约分别使用独立计数。每分钟每个来源最多新建或重置演示空间 10 次。刷新含有效 Cookie 的会话只恢复旧空间。限流前端不读取 HttpOnly Cookie，身份切换仍通过后端校验空间。演示空间过期、重置或账号禁用时，握手和心跳都会重新确认会话资格。

- JDK 25 回归通过 `RateLimitConfigTest`、`DemoRateLimitTest`、`WsHandshakeInterceptorTest`、`ConsultRelayTest` 共 11 项，另通过 `RedisBookingIT` 10 项、`ConsultWebSocketIT` 6 项、`CorsSecurityIT` 1 项。限流覆盖每分钟额度和跨节点共享，工作区检查覆盖旧 Cookie、重复刷新、来源变化、转发协议、跨源拒绝及 WebSocket 首帧鉴权。
- 真实 Vite 和两层 Nginx 都在本机转发至专用模拟后端。REST 使用 POST，WS 走 101 升级。两条链路均保留 Host、Origin 和模拟 Cookie，移除原请求中的 Forwarded，向下游写入实际连接来源。Nginx 夹具在单一容器中使用两个 server 块，外层 HTTP 的来源由连接地址确定。HTTPS 部署需要宿主机加载[边缘代理示例](../../../deploy/upgrade/edge-locations.conf)，以宿主为浏览器的第一跳，容器回环端口只允许可信本机进程访问。
- 前端 `npm run typecheck` 通过，`node --test frontend/tests/nginx-headers.test.mjs` 三项通过。

在仓库根目录复跑代理测试需安装前端依赖并预备 `node:22-alpine` 和 `nginx:1.30-alpine` 本地镜像。端口 15479 只绑定回环地址。以下为 PowerShell 命令。

```powershell
$env:BROWSER = 'none'
node tools/load/proxy-headers.mjs
$options = @('-p', 'yz-check-c5c0000000000002', '-f', 'tools/load/proxy-headers.compose.yaml')
docker compose @options up -d --pull never
try {
    Start-Sleep -Seconds 1
    node tools/load/proxy-headers.mjs edge
} finally {
    docker compose @options stop
}
```

## 双节点消息计时

使用开发提交 `27ce2e1` 的应用源码，演示模式打开，后端各限 0.8 核、560 MiB。底层 MySQL 8.4 与 Redis 共用。一个无头 Chromium 浏览器中的两个页面通过临时 Nginx 分别连到两个实例。两个页面使用同一个访客空间的不同身份。

[原始记录](ws.jsonl) 中第 0 轮为预热。正式轮次每轮 20 条，两个方向各 10 条，交替串行发送。浏览器发送前与对端处理事件时分别记录 `performance.timeOrigin + performance.now()`，单位为毫秒。每条等待回执、发送端回显和接收端消息，核对三者 ID、请求标识、消息正文与已见 ID 集合。五轮 P95 为 63.2、134.5、37.5、26.7、34.1 ms。合并 100 条的第 95 个观测值为 60.9 ms。这里测量同机单会话往返切换时的单向送达，未施加多会话并发压力。

第一次探针丢失外部端口头，导致握手失败。补齐代理头后，第二次把自己的回显误当成对端新消息。修订探针按三种帧分别核对，通过后保留全部正式样本。两次调试均在独立演示空间执行。

在已启动的双实例专属 Compose 栈复跑时，先指定实际项目名，核对两个后端容器名和网络。以下与 Docker 工作流使用同一代理配置。探针只在本机请求，创建一个模拟体验空间并正常结束问诊。

```powershell
$env:BROWSER = 'none'
$project = 'yz-check-consult'
$relay = docker run --rm -d --network "${project}_default" -e BACKEND_ONE="$project-backend-1" -e BACKEND_TWO="$project-backend-2" -p 127.0.0.1:15485:8080 -p 127.0.0.1:15486:8081 --mount "type=bind,source=$((Get-Location).Path)/tools/load/relay.conf.template,target=/etc/nginx/templates/default.conf.template,readonly" nginx:1.30-alpine
if ($LASTEXITCODE -ne 0) { throw '代理启动失败' }
try {
    Start-Sleep -Seconds 2
    $env:TEST_PORTS = '15485,15486'
    node tools/load/consult-latency.mjs
} finally {
    docker stop $relay
}
```
