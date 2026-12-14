# 愈爪|宠物医院预约与在线问诊平台

[![CI](https://github.com/chake111/yuzhua-pet-clinic/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/chake111/yuzhua-pet-clinic/actions/workflows/ci.yml)

愈爪支持多院区挂号和在线图文问诊。宠主可以按所需服务和距离找医生，确认排班与价格，完成付款后到院报到。医生在工作台管理问诊和病历，院区管理员负责排班和停诊，总部查看集团统计。

[业务规则与架构](docs/architecture/README.md) · [基线审查](docs/reviews/现有系统业务审查报告.md) · [验收证据](docs/test-evidence/20261212-integration/验收记录.md) · [部署与回退](docs/operations/部署备份与回退.md) · [文档索引](docs/README.md)

[在线体验四个角色](https://yuzhua-petclinic.top/demo/) · [本地体验](#本地体验) · [多院区复验与源码定位](docs/test-evidence/20261213-clinic-operations/README.md)

[连锁医院运营指南](docs/operations/连锁医院运营.md)介绍各角色的权限与交接。在线体验无需注册或密码。先以宠主身份挂号并模拟付款，再从「切换」菜单进入前台报到、医生接诊和总部看板。同一天的访客共用样本，请只填虚构资料。

宠主端与后台共用 Vue 3 和 TypeScript 工程。Spring Boot 4.1 提供 REST 和 WebSocket 接口，前端类型由 OpenAPI 3.1 契约生成。MySQL 8 保存业务数据。

## 界面预览

以下页面截自本地运行的医院系统。按[城东门诊流程](docs/operations/连锁医院运营.md)可核对前台权限、接诊和退款。

| 选择院区 | 确认挂号 | 总部工作台 |
| --- | --- | --- |
| <img src="docs/screenshots/clinic-selection.png" width="200" alt="筛选城东分院的医生"> | <img src="docs/screenshots/clinic-booking.png" width="200" alt="确认院址、服务、价格和报到截止"> | <img src="docs/screenshots/clinic-dashboard.png" width="590" alt="总部工作台的就诊日汇总、停诊处理和渠道核账"> |

[历史单院界面](docs/screenshots/) · [业务流程与技术决策](docs/career/面试与技术决策.md)

## 一次门诊中的分工

| 角色 | 日常操作 | 异常处理 |
| --- | --- | --- |
| 宠主 | 建立宠物档案，按服务项目、地点和时间选医生，付款后到院报到 | 定位未完成时可手选院区。价格或地址变化时重新核对。停诊后查询退款并改约 |
| 医生 | 接受问诊、建议到院，核对授权后查看病历，接诊并完诊 | 断线后补查消息。撤销授权后更新病历访问范围 |
| 院区前台 | 维护排班、确认报到、核对本院订单 | 停止放号时保留已有预约。整场停诊后跟进已报到和接诊中的订单，登记联系结果后办理退款 |
| 总部管理员 | 跨院查看经营看板和订单，维护医生、科室与服务项目 | 按原支付号核对迟到和重复收款，人工核实后按原退款号重查 |

宠主可先浏览医生。登录后可发起图文问诊，在线交流独立于门诊号源。挂号后有 30 分钟发起付款，结果待核实时最多再保留两分钟。报到窗口与停诊规则见[业务状态图](docs/architecture/README.md#预约和支付状态)。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | Vue 3.5、TypeScript 5.8、Vite 5.4、Element Plus、Pinia 2、Vue Router 4、ECharts 6、openapi-typescript 7.13 |
| 后端 | Spring Boot 4.1.3 JDK 25 LTS MyBatis-Plus 3.5.18 Jackson 3 原生 WebSocket（15 密封帧） jjwt 0.13.0 JSpecify + ErrorProne + NullAway |
| 接口文档与契约 | springdoc-openapi 3.2.0 + Swagger UI（OpenAPI 3.1.0），离线导出 `contracts/openapi.json` -> `frontend/src/api/schema.d.ts` |
| 数据 | MySQL 8.4、Redis、RabbitMQ、SeaweedFS。独立支付网关用 SQLite 保存本地交易记录 |
| 认证 | JWT（HMAC-SHA，jjwt 按密钥长度自动选 HS256/384/512；7 天）+ `HandlerInterceptor` 路径前缀 Fail-Closed 鉴权 + `@RequireRole` / `@PublicEndpoint`；密码 BCrypt |

预约由 MySQL 排班行锁和条件更新控制余号，幂等键用于找回重复请求的原单。Redis 预扣可以按部署配置开启，单实例默认关闭。详见[抢号与问诊性能对照](docs/test-evidence/20261212-booking-consult/README.md)。

## 持续集成

- [CI](.github/workflows/ci.yml) 运行后端测试、前端校验与构建、增量覆盖率、核心变异、查重与部署脚本测试。
- [Docker](.github/workflows/docker.yml) 校验 Compose。运行态变更会构建并扫描两个镜像，再用独立栈运行浏览器主流程验收。
- [Security Scan](.github/workflows/security.yml) 扫描仓库文件。主干和周期任务运行 CodeQL 并上传后端与前端镜像的 Trivy SARIF。
- [Deploy](.github/workflows/deploy.yml) 构建按 digest 标识的镜像。生产发布须手动触发并经 `production` 审批。

本地用 `npm run check:l1` 快速验收，合并前用 `npm run check:l2` 运行全量门禁。两级合入规则由 [CODEOWNERS](.github/CODEOWNERS) 和 GitHub 分支保护共同实施。规则切换验收完成后，控制面变更须经维护者审批，其他改动可在必需检查通过后自动合入。

## 测试与压测

### 单元测试

```bash
cd backend && mvn --batch-mode --no-transfer-progress test
```

覆盖 JWT 密钥与令牌版本、账号状态校验、状态取值、批量查询、WebSocket 会话注册表、配置启动期校验（租约有效期必须为正、慢 SQL 阈值不能为负），以及预约与排班两个核心服务的越权隔离、状态机、前置拒绝与表单写语义；清扫任务的租约跳过/释放与租约有效期校验，慢 SQL 拦截器的阈值语义、异常透传、4/6 参 query 签名与 MyBatis-Plus 改写只记一次也在其中。下单幂等键的预查、唯一键回读、重放等真实链路由集成测试覆盖。只跑 surefire，不需要 Docker。

### 集成测试

```bash
cd backend && mvn --batch-mode --no-transfer-progress verify
```

需要 Docker Desktop 已启动（`docker info` 有输出）：Testcontainers 拉起临时 MySQL，覆盖下单、支付幂等、取消退号、超时释放、取消与清扫竞态、下单幂等键（重放/20 并发同键/跨用户/换时段/取消后重放）、清扫任务 DB 租约，以及 100 线程抢 20 个号源。`*IT` 由 maven-failsafe-plugin 在 `verify` 阶段执行，`test` 阶段不会跑。

CI 的 backend job 已经执行 `mvn verify`，接入 failsafe 后这些集成测试随流水线自动运行，不需要改 workflow。

### 压测

```bash
bash tools/load/run-load.sh
```

脚本使用独立的 Compose 项目 `yuzhuaload`，数据库卷和上传卷均有项目名前缀。

| 场景 | 号源 | 并发 |
| --- | --- | --- |
| race | 100 个 | 100 VU 同抢 |
| oversell | 20 个 | 100 VU 同抢 |

`run-load.sh` 串起 `fixture.sql` 造数据、`booking-race.js` 施压、`verify.sql` 核对库内终态。成功与拒绝按响应体 `code` 判定（拒绝还要求 `msg` 含「号源已约满」），不按 HTTP 状态；鉴权失败和业务失败在 HTTP 层同样返回 200。脚本为隔离栈提供测试专用 MySQL/JWT 默认值，干净 checkout 可直接运行；需要改口令时用同名环境变量覆盖。

稳态读混合压测用独立脚本（默认 30 req/s × 3 分钟，只读接口，带 Prometheus/Grafana）：

```bash
bash tools/load/run-steady.sh
```

默认保留 `yuzhuaperf` 栈供截图，结束时打印 Grafana 地址与清理命令；`KEEP=0` 会自动 `down -v`。`RATE` / `DURATION` / `PRE_VUS` 可覆盖默认值。

### 覆盖率与质量门禁

后端 `mvn verify` 对 `SlowSqlInterceptor` 执行 JaCoCo 行覆盖率 `>= 95%` 门禁。双端增量可执行行覆盖率须达到 `80%`，目标文件以 [覆盖率脚本](tools/check-diff-coverage.mjs) 为准。PIT 和 Stryker 对 [变异清单](.guardrails/mutation-policy.json) 中每个核心文件执行 `70%` 门禁。

### 可观测性

慢 SQL 阈值 200ms，日志只带 statement、type、elapsed、failed，参数不进日志；traceId 由日志 pattern 带出。可选观测栈（Prometheus/Grafana）的启动方式见[部署步骤](docs/部署步骤.md) 7.1 节。解读压测结果时注意：k6 的 p95 是客户端观测的端到端耗时，Grafana 的 p95 来自服务端 histogram，两者不会完全相等；稳态读压测与 race/oversell 写并发场景的 p95 不可直接比较。

新结果按日期归档到 `docs/test-evidence/`。[四角色门诊验收](docs/test-evidence/20261213-clinic-handover/README.md)记录正常完诊、停诊交接和退款结果。可从[多院区复验](docs/test-evidence/20261213-clinic-operations/README.md)查看当前样本和源码。历史对照见 [k6 基线](docs/test-evidence/20261130-load-baseline/)和[变异测试基线](docs/test-evidence/20261130-test-eng-overhaul/SUMMARY.md)。

## 本地体验

本地验收请使用预置资料。在仓库根目录将 `.env.example` 复制为 `.env`，保留已有配置。填入 MySQL 两个口令和至少 32 字节的 JWT 密钥。七服务另外填写存储访问密钥、Redis 和 RabbitMQ 口令、至少 32 字符的 `MOCK_GATEWAY_SECRET`。密钥分别随机生成，保存在本机。

| 路线 | 使用场景 | 验收标志 |
| --- | --- | --- |
| 三服务 | 本地浏览及同步确认付款 | 三个服务健康，付款后预约生效 |
| 七服务医院 | 长期账号、跨设备挂号、渠道回执 | 城东医生和前台查到同一单，原渠道退款状态同步 |

下列命令在 Bash 中运行。每次选择一条路线，网站地址为 [127.0.0.1:8088](http://127.0.0.1:8088)。切换前用相同项目名和 Compose 文件执行 `down` 释放端口。每条路线使用独立的数据库卷和上传卷。首次启动会导入预置账号与排班。

```bash
# 三服务
YUZHUA_MYSQL_VOLUME=clinic_basic_db YUZHUA_UPLOADS_VOLUME=clinic_basic_files \
  docker compose -p clinic-basic up -d --build --wait --wait-timeout 360

# 七服务医院
YUZHUA_MYSQL_VOLUME=clinic_hospital_db YUZHUA_UPLOADS_VOLUME=clinic_hospital_files \
  YUZHUA_PAYMENT_CHANNEL=MOCK \
  docker compose -p clinic-hospital -f compose.yaml -f compose.infrastructure.yaml up -d --build --wait --wait-timeout 360
```

普通登录请使用[本地开发账号](#本地开发账号)。要在本机开放[免密体验](http://127.0.0.1:8088/demo/)，请在七服务启动前设置 `YUZHUA_SHOWCASE_ENABLED=true` 和 `YUZHUA_PAYMENT_CHANNEL=MOCK`，保持限流开启。详见[体验数据与权限](docs/operations/公开体验隔离方案.md)。

七服务自动验收需要 Node.js 和 Playwright Chromium。仅在专用样本库执行 `CLINIC_TEST_URL=http://127.0.0.1:8088 node tools/hospital-check.mjs`。脚本会注册宠主、上传图片、完成付款与退款，并取消一场空闲门诊。开诊后且仍可挂号时可设置 `REQUIRE_VISIT=true` 强制验证完诊与评价。

存量系统升级及生产发布请按[多院区部署、备份与回退](docs/operations/部署备份与回退.md)核对卷名、总部名单、三个应用镜像和七服务验收证据。

## 分别启动前后端

```bash
# 1. 仅在独立开发库执行，01_schema.sql 会删除并重建同名数据库
mysql -uroot -p --default-character-set=utf8mb4 < sql/01_schema.sql
mysql -uroot -p --default-character-set=utf8mb4 yuzhua < sql/02_data.sql

# 2. 后端（8081，上下文 /api）。JWT 密钥没有默认值，未设置会启动失败
export JWT_SECRET='dev-only-please-use-a-random-32-byte-secret'
cd backend && mvn spring-boot:run

# 3. 前端（5173，代理 /api 到 8081）
cd frontend && npm ci && BROWSER=none npm run dev
```

打开[本地前端](http://127.0.0.1:5173)。本地开发的前置条件、端口冲突处理与目录约定见 [docs/部署步骤.md](docs/部署步骤.md)。

## 本地开发账号

本机样本账号的初始密码为 `123456`。共享环境对外开放前，须改密或禁用这些账号。

| 入口 | 账号 | 身份 | 说明 |
| --- | --- | --- | --- |
| `/` | `zhangsan` | 宠主 | 有预约、病历和进行中的问诊会话 |
| `/` | `lisi` | 宠主 | 新用户，可从建档开始预约 |
| `/admin/login` | `admin` | 总部管理员 | 集团经营看板 |
| `/admin/login` | `service01`、`service02`、`service03` | 院区前台 | 依次负责旗舰总院、城东分院、城南分院 |
| `/doctor/login` | `doctor01` | 医生（陈明远） | 有当日排班 |
| `/doctor/login` | `doctor03` | 医生（赵启铭） | 城东门诊，与 `service02` 配合 |
| `/doctor/login` | `doctor11` | 医生（刘恋） | 有进行中 / 待接诊 / 已结束的图文会话，和一张待接诊的到院单 |

`zhouba` 为已停用账号，用于验证账号状态。

## 目录结构

```
├── contracts/      openapi.json 离线 OpenAPI 3.1 契约（LF 锁定，OpenApiContractTest 比对）
├── sql/            01_schema.sql 建表 + 02_data.sql 种子数据（脱敏但贴近真实）+ migrations/ 增量迁移
├── backend/        Spring Boot 4 服务（JDK 25 + JSpecify/NullAway + ErrorProne + ArchUnit）
│   └── src/main/java/com/yuzhua/
│       ├── common/     ApiResult（Result / OptionalResult / EmptyResult）/ PageResult / BizException / 全局异常处理
│       ├── config/     MVC、拦截器、MyBatis-Plus、Jackson 3、OpenAPI 3.1
│       ├── props/      AppProperties、BrandProperties 配置属性叶子包
│       ├── consult/ws/ ConsultPushGateway、DoctorPresenceGateway 与 15 个 WS 密封帧
│       ├── security/   JWT 工具、AuthInterceptor、WsHandshakeInterceptor、AccountGuard
│       ├── controller/ client/（用户端） admin/（后台） common/（上传）
│       ├── service/    业务层（预约、排班、问诊、病历、评价、统计）
│       ├── entity/ mapper/ dto/ vo/
│       ├── websocket/  会话注册表与图文消息处理器
│       └── task/       超时未支付订单清扫
├── frontend/       Vue 3 + TypeScript 单工程
│   └── src/
│       ├── api/      按端拆分的契约接口封装（http.ts + types.ts + schema.d.ts，原生 fetch 零 axios）
│       ├── assets/   logo 与吉祥物图等静态资源
│       ├── layouts/  ClientLayout（窄栏 + 底部 tab）/ AdminLayout（侧边菜单）
│       ├── router/   路由表（用户端与后台两套入口）
│       ├── views/    client/（用户端页面） admin/（后台与医生端页面）
│       ├── components/ ConsultPanel、ImageGallery、ImageViewerHost、ImageUpload、DeptIcon、MedicalRecordSheet、PaymentTicket、LoadFailure、LoginScene、LoginForm、ChangePasswordForm、DoctorCard、PetForm、PetPicker、StatusChip
│       ├── stores/   登录态与账号信息
│       ├── styles/   全局样式与变量
│       └── utils/    枚举文案、时间金额格式化、token、WebSocket 客户端、图片查看器状态、列表滚动、病历与排班展示、科室图标素材
├── docs/           部署步骤 / 测试证据 / 界面截图
├── tools/          本地校验、契约同步、浏览器验收、截图与压测工具
└── .github/        CI 工作流与 Dependabot
```

## 文档

- [文档索引](docs/README.md)：所有文档的入口
- [OpenAPI 契约](contracts/openapi.json) 与[前端类型](frontend/src/api/schema.d.ts)
- [数据库表与索引](sql/01_schema.sql)
- [部署步骤](docs/部署步骤.md)：环境要求、建库、启动、生产构建、常见问题

## 已知边界

- 本地开发默认在应用内确认付款并使用本地文件存储，付款流程不扣款。启用独立网关、消息队列和对象存储时，叠加 `compose.infrastructure.yaml`，按[部署手册](docs/operations/部署备份与回退.md)填写凭据。
- 支付宝通道仅接入开放平台的开发环境，需单独配置凭据。获得授权后可验证回调、查单与退款流程。
- 医生账号由管理员在数据库/后台维护，没有自助入驻与资质审核流程。
- 会话消息只有文字、图片和到院建议卡片，没有视频、语音与文件。
- 医生从医管后台进入接诊和问诊工作台。停诊信息可在宠主首页与预约详情查看。
- Swagger UI 与 OpenAPI 描述（`/api/swagger-ui.html`、`/api/v3/api-docs`）免登录公开，便于联调。上公网前应在网关屏蔽或以 `springdoc.api-docs.enabled=false` 关闭。
- 部署前核查跨域、WebSocket 握手、来源 IP 和限流。宿主机反向代理配置见 `deploy/upgrade/edge-locations.conf`。
