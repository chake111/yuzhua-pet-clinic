# 多院区门诊复验

2026 年 12 月 13 日，使用[本轮源码](https://github.com/chake111/yuzhua-pet-clinic/tree/7ff38ddd9e4a6384411edbcc50e99cb624089346)。按[城东门诊](../../operations/连锁医院运营.md)体验四个角色，按[本地体验](../../../README.md#本地体验)选择运行方式。

## 业务验收

| 复现条件 | 结果 | 复验入口 |
| --- | --- | --- |
| 从旧库升级，原前台没有院区 | 一致性查询标出越权风险。激活脚本将原前台归到旗舰总院并更新令牌版本，前后核对总部名单 | [升级与新库检查](../../../tools/schema-smoke.py) · [激活脚本](../../../deploy/upgrade/activate.sh) |
| 医生没有启用的同院接诊账号 | 拦截放号、挂号和收款。已约订单进入院方处理范围 | [接诊资格与交接](../../../backend/src/test/java/com/yuzhua/it/ClinicOperationsIT.java) |
| 刷新号源时诊费从 100 改为 180 元，定位迟到，或目录读取失败 | 同步报价、地址和条件版本。定位中可等待或手选，院址缺失时保留输入并提示重试 | [浏览器五个场景](../../../frontend/tests/booking-conditions.browser.mjs) |
| 停止放号、医生停诊、整场取消 | 已约订单保留地址。前台可登记联系结果，接诊中订单经交接后可由院方取消退款。通知按取消方和时间筛选后分页 | [停诊处理](../../../frontend/src/views/admin/ClinicOperations.vue) · [后端用例](../../../backend/src/test/java/com/yuzhua/it/ClinicOperationsIT.java) |
| 一单多笔迟到收款，部分退款待核实 | 逐笔显示原支付号与退款号，跨院操作被拒。人工重查沿用原退款号，渠道回执决定结案 | [支付流水](../../../backend/src/test/java/com/yuzhua/it/PaymentFlowIT.java) · [核账服务](../../../backend/src/main/java/com/yuzhua/service/ClinicOperationsService.java) |

## 抢号对照

单个宠主账号模拟多只宠物。每组先预热 10 次，再各跑 5 轮。每轮有 850 次挂号请求和 50 次科室读取，其中同键场景的 100 次提交对应同一张订单。两组合计 **8,500 次正式提交**。库存、订单、队号及幂等键逐轮核对，额外失败、重复扣号和超卖均为零。另停掉预扣开启组的 Redis，独立执行 1 轮 850 次提交。

每格为关闭预扣 → 开启预扣。耗时单位为毫秒。每轮按最近秩取 P95，再取 5 轮中位数。500 抢 20 时，成功组取 20 个值中第 19 个，全量组取 500 个值中第 475 个。行锁计数取该轮前后 MySQL 实例全局状态差，包含同期后台任务。等待毫秒是所有等待的合计。

| 场景 | 成功 P95 | 全量 P95 | 满号 P95 | 行锁等待次数 | 累计等待毫秒 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 100 抢 100 | 1941 → 1838 | 1941 → 1838 | — | 99 → 99 | 17040 → 16150 |
| 100 抢 20 | 421 → 392 | 880 → 792 | 882 → 798 | 99 → 99 | 6958 → 6364 |
| 500 抢 20 | 521 → 559 | 3501 → 3183 | 3501 → 3185 | 499 → 499 | 28521 → 25862 |
| 同键重放 | 107 → 110 | 107 → 110 | — | 0 → 0 | 0 → 0 |
| 50 抢 20 并发 50 读 | 393 → 397 | 612 → 591 | 619 → 594 | 49 → 49 | 4734 → 4391 |

500 抢 20 的成功 P95 上升 7.3%，全量 P95 下降 9.1%。[预扣脚本](../../../backend/src/main/java/com/yuzhua/service/SlotLedger.java)遇到空库存或初始化竞争会放弃预扣凭证，[预约协调](../../../backend/src/main/java/com/yuzhua/service/BookingCoordination.java)继续进入 MySQL 事务确认库存。这解释了为何等待次数仍接近请求数。Redis 另承担同键互斥和跨节点消息转发。单实例默认关闭预扣。

原始样本见[关闭](booking-off.jsonl)、[开启](booking-on.jsonl)和[停机](booking-degraded.jsonl)。在仓库根目录离线复核三次实验。

```bash
node tools/load/compare-booking.mjs docs/test-evidence/20261213-clinic-operations --single-node
node tools/load/compare-booking.mjs docs/test-evidence/20261212-resource-limits --single-node
node tools/load/compare-booking.mjs
```

[早期实验](../20261212-booking-consult/README.md)与[限额对照](../20261212-resource-limits/README.md)中，500 抢 20 的成功 P95 分别为 1291 → 864 ms 和 689 → 722 ms。早期实验另含双节点场景，双节点 100 抢 20 为 1162 → 1262 ms。三次实验各自保留原样本，宿主机负载、镜像和限额有差异。

## 故障与恢复

| 实验 | 注入与观察 |
| --- | --- |
| Redis | 在独立七服务项目停掉缓存后执行一轮。500 抢 20 产生 20 张订单、480 次满号，成功 P95 为 548 ms。同键重放 100 次生成一单，数据库记录 9 次行锁等待。恢复缓存后执行 k6，100 抢 100 和 100 抢 20 分别入库 100、20 张，队号及余额核对均通过。 |
| RabbitMQ | 在上述临时库停止队列。取排班 9002 一笔未付单，将到期时间与发件箱的 EXPIRE 投递时间一起设为数据库当前时间加 2 秒。计时约 8.38 秒时已取消，余号由 0 变 1，投递失败一次，消费记录为 0。重启队列后，计时约 16.32 秒时累计失败两次，最终已发送，消费记录和取消日志各一条，余号仍为 1。单笔轮询含 Docker 调用和等待。另见[自动化重投与补偿](../../../backend/src/test/java/com/yuzhua/it/PaymentDeliveryIT.java)。 |
| SeaweedFS | 用[上传样本](../../../tools/demo-check.mjs)完成预签名和 PUT，在确认前停止存储。确认业务码为 503，读取为 404。第一次试验在容器恢复健康后立即确认仍为 503。第二次试验保留原文件 ID 和 ETag，恢复后前两次确认返回 503，第三次成功，下载字节与源图一致。从开始停机计时约 20.56 秒。复查时由测试脚本重发确认请求。另见[授权与摘要校验](../../../backend/src/test/java/com/yuzhua/it/ObjectFileIT.java)。 |

## 运行条件和命令

- Windows 本地 Docker 可见 16 个逻辑处理器和约 7.6 GiB 内存。单后端内存上限 560 MiB，未施加两核 CPU 预算。使用本机已有运行镜像，挂载本次 JAR、前端构建和网关代码，调整了启动命令与健康探针。测试流量限本机回环和 Docker 内网。全程使用虚构资料和模拟付款。
- JDK 25，Node.js 22.23.2。JAR 的 SHA-256 为 `2715b1db16b035e8acfd0103fd66c68f50cbfb2ae6d7d0d3686373422bfc131a`。OpenAPI 文件本机摘要为 `921d2ce5ce1b43e4a075e7f586d78044bcd411ec342980a648e175b435ed1e0e`。
- 后端在 `backend` 执行 `mvn -o verify`，1,278 项单元测试和 103 项集成测试通过。前端在 `frontend` 执行 `npm run verify`，首屏入口 gzip 82.00 KB，预算 85 KB。补充两条请求测试后，ESLint 和 `npm run test:lcov-report` 的 244 项全部通过。相对 `a303862`，覆盖率脚本纳入的新增行 Java 为 104/104，TypeScript 为 29/29。
- 无头浏览器运行 `booking-conditions`、`nearby`、`design-rules`、`payment` 及 `payment-ticket`。支付票据回归通过 32 个场景与 8 张截图。三服务验证了同步模拟付款，七服务医院验证了跨设备读取和院区隔离。七服务访客启用 `REQUIRE_FULL_STACK=true` 与 `REQUIRE_VISIT=true` 实测报到、病历、评价、退款和重置。
- MySQL 8.4 升级与新库检查通过。发布门禁 6 项测试通过。分别改变 JIT、预扣、访客模式和支付渠道，Compose 配置指纹随之变化。

重新施压需要全新的专用样本库。依照七服务医院配置，使用 `yz-check-booking` 加数字作为 Compose 项目名，数据库和上传卷均按项目单独命名。两组各自启用全新数据卷，限流仅在本机压测环境关闭。后端分别设置 `YUZHUA_BOOKING_PREDEDUCT=false` 和 `true`，确认容器实际值。为测试进程设置该库的 `MYSQL_PWD`，再按下例运行。`PROFILE` 只标记样本，开关由后端读取。

```bash
BENCH_DB_CONTAINER=yz-check-booking1-db-1 TEST_PORTS=16596,16596 PROFILE=off ROUNDS=5 node tools/load/booking-load.mjs
BENCH_DB_CONTAINER=yz-check-booking2-db-1 TEST_PORTS=16597,16597 PROFILE=on ROUNDS=5 node tools/load/booking-load.mjs
```

停机组在第二个专用项目停掉 Redis 后用 `PROFILE=degraded ROUNDS=1` 重跑，结束后恢复服务。双节点问诊脚本另需同项目的 `BENCH_REDIS_CONTAINER`，例如 `yz-check-booking2-redis-1`。正式镜像两小时混合负载、完整备份恢复、支付宝沙箱与公网验收仍待执行。

## 旧验收记录的源码定位

历史分支整理后，部分归档短提交号无法从 GitHub 打开。下表逐项比较本地 Git 树或文件对象 ID，范围限定在列出的目录或文件。复查时以[本次代码](https://github.com/chake111/yuzhua-pet-clinic/tree/7ff38ddd9e4a6384411edbcc50e99cb624089346)和上方复验结果为准。历史迁移摘要、数据库版本键和旧版回退标记继续保留。

| 归档编号 | 可访问的对照版本 | 内容相同的范围 |
| --- | --- | --- |
| `27ce2e1` | [dfca9b6](https://github.com/chake111/yuzhua-pet-clinic/tree/dfca9b643954ffa03839f0822d71eab41a9828d3) | `backend`、`frontend`、`contracts`、`sql` 四棵目录树 |
| `818757f` | [a303862](https://github.com/chake111/yuzhua-pet-clinic/tree/a303862a2d53dcc2fb4aa4ff56b9a05be9efe18b/backend/src/main/java/com/yuzhua/service) | BookingCoordination、SlotLedger |
| `87459b8` | [a303862](https://github.com/chake111/yuzhua-pet-clinic/tree/a303862a2d53dcc2fb4aa4ff56b9a05be9efe18b/backend/src/test/java/com/yuzhua) | FileStorageService、ObjectFileIT、LegacyFileMigrationIT |
| `8dafed4` | [a303862](https://github.com/chake111/yuzhua-pet-clinic/tree/a303862a2d53dcc2fb4aa4ff56b9a05be9efe18b/backend/src/main/java/com/yuzhua/service) | PaymentRecovery、ClinicCancellationService |
| `ad2c490` | [a303862](https://github.com/chake111/yuzhua-pet-clinic/tree/a303862a2d53dcc2fb4aa4ff56b9a05be9efe18b/backend/src/test/java/com/yuzhua) | AccountGuard、ClinicReceptionIT、RedisBookingIT |
| `5c518d8` | [a303862](https://github.com/chake111/yuzhua-pet-clinic/tree/a303862a2d53dcc2fb4aa4ff56b9a05be9efe18b/backend/src/test/java/com/yuzhua) | SlotLedger、ConsultWebSocketIT、BookingCoordination |
