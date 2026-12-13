# V5 交易与到院流程的本机验证

2026-12-12，B 工作树。代码基于 `8dafed4`，复核时增加了体验空间关闭后的回调校验。全程使用本地模拟用户和独立账本。浏览器使用无头模式，前端使用 `BROWSER=none`。真实支付宝账户、外网付款、公网回调及跨主机容灾等待单独授权。

## 实测结果

| 范围 | 环境与结果 |
|---|---|
| 初始审查 | `a5cc270` 的 72 项预约与排班测试通过。问题和证据见 [audit-b.md](audit-b.md)。 |
| 预约、排班与架构 | JDK 25，报到及整场停诊版本 589 项测试通过。最终以 504b9b9 串行复跑 271 项，失败、错误和跳过均为 0。包括 200 个预约状态性质用例、35 项预约服务、12 项架构规则、12 项隔离集成、6 项定时任务、4 项支付网关和 2 项报到窗口测试。 |
| 交易数据库 | 在工作树的临时目录内初始化 MySQL 8.0.38，仅监听 127.0.0.1。基于空库和演示用院区字段运行 B 迁移。使用事务回滚的本地 Spring Boot 探针，覆盖 `PaymentFlowIT` 的场景和真实 Java 到 Node 的创建、付款、查单、取消与退款。 |
| 合并基线的自动化 | A 的 eb0f5a2 合入 B 后，335cfc9 的 Java 定向 38 项全部通过，包含真实 Testcontainers MySQL 与 RabbitMQ 确认、重放和数据库补偿。Spring 客户端和回调测试使用本机 HTTP 服务。沙箱预下单、查单、退款及重查使用内存中带真实签名的合成应答。随后加入双节点抢占和存量模拟退款回归，24 项定向测试均通过，其中 13 项为真实 MySQL 交易集成测试。 |
| 模拟渠道 | Node 22.23.2 的 `node:sqlite`，单独的进程与临时账本。重启后查原单、重复通知、通知丢失、退款成功后断连、按原退款号再查和错误签名均通过。 |
| 消息投递 | 镜像 `rabbitmq:4.1-alpine`，摘要 `sha256:2a9fb5a6f038b482dda21de3adb25c250db2dcfbfdc489832071cf62309f93d6`。在独立容器启用发布确认，测试时关闭普通扫单，实测超时事件释放 1 号。重投同一事件后消费记录和取消审计各 1 行。 |
| 数据库补偿 | 使用独立数据库和单节点 Spring Boot。关闭 MQ，禁用旧清扫器，先将待核实单推进到释放前 5 秒。2 秒时仍保留。按数据库时钟每 100 毫秒观察，首次发现已取消并退号时超过第 32 分钟 **339 毫秒**。这是本地单笔实测。 |
| 支付宝沙箱适配 | 在本机临时生成 RSA 密钥，验证 RSA2 成功、错误商户、重复字段、签名后篡改拒绝。本地渲染二维码通过。外部预下单、查单和退款协议仍待沙箱实测。 |
| 前端 | B 侧组合临时 OpenAPI、C 的授权摘要组件、D 的图片 URL 类型，类型检查和变更文件 ESLint 通过。样式护栏、14 项规则测试和生产构建通过。生产预览下原有支付回归 32 个场景和 8 张截图通过。新增模拟支付与支付宝沙箱两个界面场景均通过，浏览器使用模拟接口响应。 |

## 重跑主要测试

从仓库根目录执行模拟网关回归。SQLite 文件仅写入 `backend/target/mock-test`。

```sh
node --test mock-pay-gateway/gateway.test.mjs
node --test frontend/tests/v5-gateway.test.mjs
```

后端在 `backend` 目录执行。集成测试通过 Testcontainers 启动独立 MySQL，使用合并后的 `sql/01_schema.sql`。PaymentDeliveryIT 另外启动独立 RabbitMQ 容器。B 早期测试使用上述本地临时库和事务探针，合并基线后的自动回归使用 Testcontainers。

```sh
mvn -B -ntp -Dtest=AlipaySandboxTest,PaymentHttpTest,PaymentTaskTest,PaymentGatewayTest,VisitWindowTest,AppointmentServiceTest,AppointmentStatePropertyTest,AppointmentSweepTaskTest,ArchitectureRulesTest test
mvn -B -ntp -Dit.test=PaymentFlowIT,PaymentDeliveryIT,ClinicalInvariantsIT,ExpireAndRaceIT verify
```

前端在 `frontend` 目录构建并用本机生产预览启动。PowerShell 下先执行 `$env:BROWSER='none'`，并设置 `$env:PAYMENT_TEST_URL='http://127.0.0.1:5189'`。在另一个相同环境的终端执行浏览器回归。

```sh
npm run typecheck
npm run style-guard
npm run build
npx --no-install vite preview --host 127.0.0.1 --port 5189 --strictPort
```

```sh
node tests/payment-ticket.browser.mjs --workers 2
node tests/v5-payment.browser.mjs
```

本机曾同时启动两个 Maven 测试进程，测试类编译相互覆盖，出现临时类缺失。最终 271 项在同一工作树串行通过。首次直接使用冷启动 Vite 开发服务器时，原浏览器脚本等待输入框超过 8 秒。改用本地生产预览后按原始超时限制全部通过。

## 交易与消息复核步骤

1. 在隔离库配置演示医生、院区、服务、排班和宠主。在后端启用 `YUZHUA_PAYMENT_ENABLED=true`，模拟网关和后端共享一次性 `MOCK_GATEWAY_SECRET`，长度至少 32 字符。将 `MOCK_GATEWAY_URL` 指向本地网关，`MOCK_NOTIFY_URL` 指向隔离后端的 `/api/payment/callback/mock`。网关健康检查为 `GET /healthz`。
2. 先挂号并记录号源余额。使用订单所有者请求 `POST /client/payments`，只传 `appointmentId` 和 `channel=MOCK`。同渠道重试应返回相同 `payNo`。在返回的收银台地址确认模拟付款。用 `GET /client/payments/{payNo}` 检查状态，从原订单取消，核对 `refund_order` 和渠道记录中的同一退款号。
3. 单独测试故障时启动带 `MOCK_FAULTS=true` 的隔离网关。私有接口使用原始 JSON 的 HMAC-SHA256 十六进制签名，测试样例在 `mock-pay-gateway/gateway.test.mjs`。可选故障包括 `drop`、`duplicate`、`refundTimeout`、`refundFail`、`unknown` 和 `late`。仅收银台路径通过反向代理对浏览器开放。
4. RabbitMQ 使用空容器、随机凭据和回环端口。后端配置 `YUZHUA_MQ_ENABLED=true`，并指定 `SPRING_RABBITMQ_HOST`、`SPRING_RABBITMQ_PORT`、`SPRING_RABBITMQ_USERNAME`、`SPRING_RABBITMQ_PASSWORD`。在本地 Spring 探针中用 `@MockitoBean` 替换 `AppointmentSweepTask` 和 `PaymentTask`，仅保留 `PaymentOutboxTask`。将一笔独立未付订单的绝对截止设为已过 3 分钟，提交对应 `EXPIRE` 事件。等待发送时间和消费记录出现，核对预约状态 3、余额恢复。仅在隔离库把该事件 `sent_at` 置空模拟发送确认后进程中断，再等待确认，检查审计和消费行数。
5. 独立观察数据库补偿时关闭消息投递，保留短周期扫单。支付截止时先查原渠道，已知未付释放。未知最多保留至第 32 分钟。本地回归还覆盖查单在截止前发出、截止后收到旧未付结果时需再次核实。测试分别覆盖保留期内截止前已付、恰在截止付款、释放后才收到回调，以及重复扣款仅一笔有效。时间推进通过测试库模拟，15 秒释放预算仍需在目标机器和目标负载下实测。

## 修复后重点复查

- 手工回拨预约创建时间不能覆盖绝对 `expires_at`。测试推进时间需同步调整对应支付尝试的截止。
- 退款事件使用毫秒时间。原测试发现在半秒后插入事件可能被 MySQL 舍入到下一秒，`ready_at` 现为 `DATETIME(3)`，消费和投递均按 `NOW(3)` 判断。
- 同事务混用 JDBC 和 MyBatis 时，预约行锁查询清理会话缓存，避免第二次渠道结算读到首次交易前的快照。
- 到院扫单以预约保存的报到截止为准，已报到、核实中或院方无法履约均不能算作患者未到诊。停止放号保留既有预约，整场停诊则逐单处理。验收还覆盖活动空间扫描和关闭期间的收银台回调。
