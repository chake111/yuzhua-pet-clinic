# 单实例限额复测与 UTC 回归

2026-12-12 · 代码 `f9239bd` · 对照 `dfca9b6` · 运行环境为本机 Docker 专用项目和测试镜像。候选 JAR 的 SHA-256 为 `61caf63c57e34694b381febdc61c35f12bc0dd756bd1f61e9dc878cde8c9cec8`。

## 十访客混合读取

复测中，15 轮的 P95 中位数从 496 ms 降至 298 ms，下降 39.9%。候选最慢一轮 509 ms。早期[原始样本](visitors.jsonl)的 5,010 ms 在本轮未稳定复现。开发宿主机同时运行的任务不同，无法用两次最大值相减来估算优化收益。

每组都用新数据库、独立卷和新的后端进程。在基础 Compose 配置上叠加 `compose.infrastructure.yaml` 和 `compose.budget.yaml`，七服务 CPU 配额合计 2 核，内存上限合计 1,644 MiB。前五轮每轮同时新建两个空间，依次确认十位访客有独立的 Cookie、账号和宠物。随后每位访客同时发起首页、宠物列表、筛选可预约医生三个请求，取收到并解析全部响应的时间。十人同时进行，一轮共三十个请求。每组十五轮，共计 2,250 个混合读取请求。按最近秩计算，十个样本的 P95 就是该轮最大值。

| 组别与逐轮数据 | 创建 P95 | 前 5 轮中位数 | 后 5 轮中位数 | 15 轮中位数 | 最慢轮 | 应用 CPU 秒 | 受限周期 |
|---|---:|---:|---:|---:|---:|---:|---:|
| [原始配置](baseline.jsonl) | 329 | 697 | 409 | 496 | 1,022 | 8.285 | 103/104 |
| [仅限制 JVM 编译层级](jit.jsonl) | 210 | 501 | 298 | 302 | 728 | 5.224 | 63/66 |
| [仅复用改写 SQL](sql.jsonl) | 254 | 500 | 396 | 398 | 895 | 6.661 | 82/84 |
| [两项组合](combined.jsonl) | 176 | 299 | 204 | 290 | 564 | 4.107 | 48/54 |
| [最终候选](candidate.jsonl) | 188 | 302 | 292 | 298 | 509 | 4.802 | 55/62 |

时间单位为 ms，CPU 列取自容器 [cpu.stat](cpu.json) 的首尾差值，包含建空间和登录。前四组分别改变 JVM 编译和 SQL 处理。最终候选还包括续期和时区修复。候选部分轮次慢于两项组合，续期调整的独立时延效益未知。

- 0.8 核后端在基线 104 个调度周期中有 103 个遇到限流。设置 `YUZHUA_JIT_TIER=1` 降低短时编译负载，允许改为 4 复测长时间运行的吞吐。
- 两层 MyBatis 拦截器按空间、院区及原 SQL 复用改写后的短 SELECT 字符串。每层最多 256 个条目。参数、查询结果和权限判定均按请求重新处理。原空间条件在无院区限制时仍生效。320 组并发作用域、缓存淘汰、长查询与写入回归见 `MybatisScopeTest`。
- 空间校验在查询时判断是否需要续期。十五秒内无需重复发出 UPDATE。竞争时再次核对有效性，过期、重置和二十四小时上限仍由数据库控制。

复核存档可执行 `node tools/load/compare-visitors.mjs`。复跑时设置 `CLINIC_TEST_URL` 为独立回环地址、`VISITORS_PER_ROUND=2` 和 `MIXED_LOAD_ROUNDS=15`，运行 `node tools/load/visitor-load.mjs`。每组使用空白体验空间，在脚本前后读取对应应用容器 `/sys/fs/cgroup/cpu.stat`。

## 交易时间与 CI

[首轮后端 CI](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48973932191) 在 UTC JVM 和上海时区 MySQL 上出现 12 个断言失败、1 个异常。本地将 JVM 设为 UTC 后复现相同 13 项。旧代码通过 `Timestamp` 转换付款截止，模拟支付路径使用 JVM 默认时区。正常付款可能误退，到期时未关闭订单，已过报到截止也未标记。

修正后直接读取 DATETIME 为 LocalDateTime。预约、支付、报到、关单和补偿使用数据库时间判断。排班返回上海时区的服务端时间。保留 UTC 环境执行 `mvn -o -q clean verify`，单测 1,274 项、集成 97 项通过，失败、错误和跳过均为 0。Java 增量覆盖率 1,852 / 2,024，91.50%。新增回归核对预约表、支付尝试及读回截止值。两种时区的运行记录分别保留。

另修复了 Stryker 复制前端目录后网关用例的路径解析问题，保留 SQLite 故障测试。Docker 双节点代理启动时可能重置连接，CI 在限时内重试后核对就绪状态，再进行问诊验证。

## 双节点回归

提交 `f634e96` 的 [CI](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48975415032)、[Docker](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48975415038) 与 [Security Scan](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48975415113) 均通过。上海时区本地重新执行 `mvn -o -q clean verify`，同样通过 1,274 项单元测试和 97 项集成测试。

本地双后端均开启 Redis 预扣。使用 `REQUIRE_VISIT=true` 和 `REQUIRE_FULL_STACK=true` 运行 `tools/demo-check.mjs`，通过 12 组断言，覆盖两位访客、四种身份、图片、模拟支付退款、报到、病历、评价、停诊和空间重置。

采用 Docker 工作流相同的 Nginx 代理分别连接两个后端，用 `tools/load/consult-latency.mjs` 交替发送消息，核对发送确认、回显、对端接收的消息 ID 和内容。预热 4 条，再测 5 轮，每轮 20 条。[逐条耗时](relay.jsonl)中的正式轮次 P95 依次为 32.4、42.9、36.1、36.9、47.9 ms。共计 104 条，无重复或缺失。此组为本地双实例回归，七服务单实例容量另测。

## 单实例 Redis 抢号开关

使用同一候选 JAR、相同七服务和单实例容器限额，先关后开，各用独立数据库、Redis 和网关。为专用造数脚本关闭登录演示空间限制和频率限制，保留支付、MQ 和对象存储。只允许回环访问。分别核对后端环境变量为 false 和 true。两组的测试前均有一次 10 抢 10 预热。每个场景运行 5 轮，下表是成功请求 P95 的五轮中位数，单位 ms。

| 场景 | [关闭](booking-off.jsonl) | [开启](booking-on.jsonl) | 变化 |
|---|---:|---:|---:|
| 100 人抢 100 号 | 1,916 | 1,784 | -6.9% |
| 100 人抢 20 号 | 538 | 403 | -25.1% |
| 500 人抢 20 号 | 689 | 722 | +4.8% |
| 100 次同键抢末号 | 556 | 506 | -9.0% |
| 50 人抢 20 号，同时读科室 50 次 | 464 | 445 | -4.1% |

共 8,500 次正式预约提交和 500 次科室读取。逐轮核对成功订单数、不同队号、幂等键、余额、同键回放及原单恢复。样本中超卖、误满、重复扣号、未分类失败均为零。最大退化 4.8%，通过本轮 10% 阈值。500 抢 20 的结果也说明收益随负载而变化。双实例本地及 CI 覆盖配置默认启用预扣。单实例仍保留关闭配置，正式镜像在目标主机上复核后再决定启用。

在仓库根目录运行 `node tools/load/compare-booking.mjs docs/test-evidence/20261212-resource-limits --single-node` 核验。双节点历史对照使用 `node tools/load/compare-booking.mjs`。两份数据分开统计。

重新采集需要全新的本地专用 Compose 项目。示例项目名 `yz-check-v5perf6`、`yz-check-v5perf7`，分别覆盖 `YUZHUA_BOOKING_PREDEDUCT` 为 false、true。两组都在独立覆盖文件内设 `YUZHUA_DEMO_ENABLED=false` 和 `YUZHUA_RATE_LIMIT_ENABLED=false`。使用初始化 SQL 和模拟数据。设置 `BENCH_DB_CONTAINER` 为对应专属数据库容器名，`MYSQL_PWD` 从该测试环境注入，`TEST_PORTS` 为同一个环回端口重复两次，如 `15586,15586`。用 `PROFILE=off` 或 `PROFILE=on` 及 `ROUNDS=5` 执行 `node tools/load/booking-load.mjs`，分别保存标准输出。复测后停止该临时项目。
