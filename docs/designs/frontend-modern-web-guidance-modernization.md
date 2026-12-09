# 前端、静态网关与后端传输安全现代化改造设计

- **Author**: chake111
- **Status**: Proposed
- **Date**: 2026-12-01
- **Codebase Baseline**: `3b8511a`（当前首屏入口关键路径经 `npm run bundle-budget` 实测为 `76.81 KB` gz / 门禁 `<= 85 KB` gz，`index.html` 为 `1.65 KB` gz / 门禁 `<= 14 KB` gz；与 `ADR-0012` 早期记录 `75.50 KB` 的 `1.31 KB` 差异来自后续骨架屏与路由进度条改造将首屏隔离文件由 16 个扩至 20 个）

--------------------------------------------------------------------------------

## Overview

本设计针对愈爪宠物医院预约与在线问诊平台在源码核查中确认的四类工程缺陷，结合设计前置审计使用的外部规范参考（`modern-web-guidance`），对前端应用（`frontend/`）、静态演示落地页（`deploy/demo/index.html`）、容器静态网关（`deploy/nginx/` 与 `deploy/web/Dockerfile`）、Vite 开发代理（`frontend/vite.config.ts`）以及 Spring Boot 后端传输边界（`backend/` 与 `compose.yaml`）实施分期改造。

本次改造以 **Baseline 2025（含 iOS Safari 18.3+）** 为统一浏览器支持基线，不引入外部 polyfill，并遵守仓内既有硬约束：首屏入口关键路径 `<= 85 KB` gz、首屏 20 文件零 Element Plus 隔离（见 [ADR-0012](../adr/0012-frontend-cold-start-and-asset-delivery.md)）、32 张截图尺寸基线、`frontend_src` 与 `backend_main` 零抑制配额、diff 覆盖率 `>= 80%` 与 Tier-1 变异棘轮（见 [ADR-0013](../adr/0013-code-quality-types-and-architecture-guardrails.md)）。

为将高确定性的正确性与传输安全修复同涉及多视图视觉回归的前端改造解耦，全部工作收拢为 **双轨 4 个可独立构建与验证的原子 PR**：

| 轨道与批次 | 范围与目标 | 核心风险隔离边界 |
| --- | --- | --- |
| **Track A · PR 1** | 医院时区单一工具 `clinicTime.ts`（统一支付倒计时、排班与日期快捷区间）与登录跳转校验 `redirect.ts` | 纯前端业务逻辑，零布局样式、截图尺寸与后端协议变动 |
| **Track A · PR 2** | 后端、容器 Nginx 与 Vite 代理原子传输安全：`server.forward-headers-strategy: native`、Fail-Closed 空 `allowedOrigins`、移除 `allowCredentials(true)`、WS 单轨首帧 `AuthFrame`（15→16 帧）、`vite.config.ts` `changeOrigin: false`、Nginx `$forwarded_proto` / 真实 IP 解析 / `/api/ws/` 限流 `429` / `?token=` `400` / 6 项确定性基础安全响应头 | 后端与容器 Nginx 同 SHA 原子发布与回滚，消除跨 PR 发布 `403` 风险，并隔离唯一 `CODEOWNERS` 文件（`OpenApiContractTest.java`） |
| **Track B · PR 3** | 前后台无障碍地标、Skip Link、38 条路由标题与焦点、5 个核心业务表单自动填充与防重入、10 处 `.pc-scroll-x`、高对比度、滚动条对比度、`ClientLayout` `popover="auto"`、轻量化 `toast.ts`、灯箱焦点归还、`visibilitychange` 停轮询与 `/demo` 图注结构修正 | 隔离样式、表单与交互组件变更，不改全站导航标签选择器 |
| **Track B · PR 4** | 全量 URL 导航语义化（自定义导航改 `<router-link>`、异步页 Element Plus 按钮跳转改 `<router-link custom><el-button tag="a">` 零首屏 CSS 拷贝）、未分层 `a.el-button` 字色修复与 4 套浏览器/截图/视频脚本同步 | 隔离跨 22 个视图/组件的链接语义变更与全量 32 张截图回归 |

## The Problem

前期冷启动优化与工程门禁建设解决了分包、类型检查与代码复杂度问题。经全仓源码核查，当前仍存在四类实际工程缺陷：

1. **跨时区业务计算失真与倒计时口径分裂**
   - 后端隐含按 `Asia/Shanghai` 序列化无时区时间字符串，前端多处工具与视图按浏览器本地时区解析，导致非 UTC+8 客户端或 `TZ=UTC` 环境下的支付截止时间、排班时段、当前日期与快捷日期区间出现小时级偏移或跨日错位。
   - 同一待支付订单在列表/详情（向下取整）与支付弹窗（向上取整）展示倒计时相差 1 秒；「明天」标签依赖 `+86400000ms` 步进在实行夏令时的客户端时区存在跨日误差；星期解析逻辑在 4 处文件重复实现；预约与排班管理页的日期快捷区间混用本地 `new Date()`。
2. **键盘、读屏与高对比度模式存在阻塞性无障碍缺口**
   - 管理后台缺少 `<main>`、`<nav>` 地标与 Skip Link，6 个页面存在一级标题缺失或跳级；SPA 路由切换后 `document.title` 与焦点均不更新，独立路由页（登录、注册、404）缺少主内容落位目标。
   - 4 处业务点击项（3 处图片预览、1 处病历卡片跳转）对纯键盘用户不可达；10 处后台宽表横向滚动区不支持键盘滚动；登录页清空与显隐密码按钮被排除出焦点序，提交校验失败后不聚焦首错项；5 个核心业务表单（登录、首页搜索、注册、改密、个人资料）缺失标准 `autocomplete`、`inputmode` 或原生表单提交与防重入守卫；多处 URL 跳转误用 `<button>` 替代链接。
   - Windows 高对比度模式（Forced Colors Mode）下依赖 `box-shadow` 绘制的输入框焦点环与底栏激活态会消失；问诊聊天区滚动条与浅底对比度仅 1.36:1，低于 WCAG 1.4.11 的 3:1 要求；`/demo` 前 3 张图的 `<figcaption>` 位于 `<figure>` 之外。
3. **首屏浮层与灯箱存在交互及 DOM 维护缺陷**
   - 首屏用户菜单手工维护全局 `document` 监听，未实现方向键契约却声明 `role="menu"`，关闭后也不归还焦点。
   - 首屏轻提示把普通信息与成功提示全部标为 `role="alert"`，在同一循环内交替读写布局属性引发同步重排，且手动关闭时漏清理定时器。
   - 全局图片灯箱关闭后不向触发元素归还焦点；前后台 30s 未读轮询在页面隐藏后仍持续发请求。
4. **前端、静态网关与后端传输安全边界未闭合**
   - 登录页 `redirect` 参数缺少站内路径白名单校验，存在开放重定向与登录页自循环风险。
   - 容器 Nginx 未下发基础安全响应头，写死 `X-Forwarded-Proto $scheme` 覆盖外层 HTTPS 协议头，且为防 `?token=` 落盘对 `/api/ws/` 配置了 `error_log /dev/null crit;` 屏蔽了上游故障日志。
   - 后端 `application.yml` 未开启 `server.forward-headers-strategy`，HTTP CORS 同时配置通配来源 `*` 与 `allowCredentials(true)`，WebSocket 放开 `*` 来源并通过 URL 查询参数 `?token=` 传递 JWT（易落入代理日志与浏览器历史）；同时 Vite 开发代理设置 `changeOrigin: true` 改写 `Host`，导致本地开发与 QA 端口被后端误判为跨源。

## Goals

1. **统一医院时区与倒计时口径**：全部排班、预约日期、日期快捷区间、星期标签与支付倒计时在任意客户端时区（含 `TZ=UTC`）下均以 `Asia/Shanghai` 产出一致结果，同一订单在列表、详情与支付弹窗共用同一倒计时数据源。
2. **闭合传输安全与静态网关边界**：
   - 双端登录跳转限制在站内单斜杠路径并拦截登录页自循环，保留后台医生/管理员按角色默认落点；
   - 本地开发代理保留真实 `Host` 与后端天然同源；后端启用反代协议识别、默认空跨域白名单（Fail-Closed）并移除跨源凭据开关；WS 鉴权收敛为无 query 参数的单轨首帧 `AUTH`（15→16 帧），同步派生 OpenAPI 与 TS 契约；
   - 容器 Nginx 与后端同次发布：白名单透传 `X-Forwarded-Proto`、启用受信任内网真实 IP 解析、对 `/api/ws/` 施加按 IP 限流（`429`）与前置 `?token=` 拦截（`400`）并恢复错误日志、全入口下发 6 项带 `always` 的基础安全响应头且通过 `nginx -t`。
3. **修复已识别的无障碍与导航语义缺陷**：
   - 客户端、管理后台与独立路由具备完整地标、Skip Link、连续标题层级、动态 `document.title`（引用 `src/brand.ts`）与路由焦点落位；
   - 4 处不可聚焦点击项、10 处宽表横向滚动区与 5 个核心业务表单满足键盘可达、自动填充、防重入提交与错误焦点定位；
   - 22 个视图/组件中明确执行 URL 跳转的控件迁为语义链接（异步页复用 `<el-button tag="a">` 零首屏 CSS 增量），同步更新 4 套测试/截图/视频脚本；
   - 补齐高对比度焦点/激活态指示、问诊滚动条 `>= 3:1` 对比度与 `/demo` 图注结构。
4. **简化首屏浮层与轮询行为**：用户菜单迁原生 `popover="auto"`（纯 CSS 定位），轻提示迁固定 Flexbox 容器并修复 `role` 语义与定时器清理，图片灯箱补触发焦点归还，前后台 30s 轮询在页面隐藏时暂停。
5. **守住既有体积、视觉与质量门禁**：首屏入口 `<= 85 KB` gz、`index.html <= 14 KB` gz、32 张截图全部通过尺寸基线、`frontend_src` 与 `backend_main` 零抑制配额、增量覆盖 `>= 80%` 且 Tier-1 变异棘轮不退化。

## Non-Goals

以下事项不纳入本次改造：

- 不将 11 处 CRUD `<el-dialog>`、4 处 `<el-drawer>`、12 处 `ElMessageBox`、`<el-select>`/`<el-date-picker>`/`<el-table>`，以及已按需异步加载的 `<el-image-viewer>` 替换为原生 HTML 控件（见 [Alternative D](#alternative-d-将-element-plus-业务弹窗抽屉表格或异步灯箱迁移为原生-html-原语)）。
- 不引入 `@oddbird/popover-polyfill`、`temporal-polyfill`、`DOMPurify`/`Sanitizer API` 或强制 Trusted Types（见 [Alternative A](#alternative-a-以-baseline-widely-available-为基线手写旧端兜底或引入-popover-polyfill)、[Alternative E](#alternative-e-引入-temporal--temporal-polyfill-处理日期与时区)、[Alternative F](#alternative-f-引入净化库强制-trusted-types-或改造认证体系httponly-cookie--passkeys)）；不引入 `scheduler.yield()`（当前无实测长任务阻塞瓶颈）。
- 不同步实施暗色模式（`light-dark()`）、`HttpOnly` Cookie 认证迁移、WebAuthn Passkeys（见 [Alternative F](#alternative-f-引入净化库强制-trusted-types-或改造认证体系httponly-cookie--passkeys)、[Alternative G](#alternative-g-同步实施暗色模式light-dark)）或 Cross-Origin Isolation（平台无 `SharedArrayBuffer`/多线程 Wasm 需求）。
- 不实施高摩擦/低收益的界面与微语法改造：不接入 `startViewTransition`、不引入 `document.ariaNotify` 与 `env.d.ts` 全局扩充、不改动 `toast.ts` 为 `popover="manual"`、不替换 `http.ts` 既有 `AbortController` 超时实现、不跨 store/API 透传 `priority: 'low'` 或 `signal`、不拆分 `DeptIcon.vue` 静态编译期常量 SVG、不删除 `main.css`/`admin.css` 全局减动效规则、不做局部 5 变量 `rem`/`<meta name="text-scale">`、不顺手改写 6 处工作正常的数组/属性写法或未经实测的 Vite `build.target`（见 [Alternative I](#alternative-i-引入高摩擦前端原语重写或跨层微优化)）。
- 本期不建设构建期正则 CSP 哈希生成流水线，不在容器 Nginx 引入 `map $uri` 迁移 `Cache-Control`（见 [Alternative J](#alternative-j-本期建设构建期正则-csp-流水线或将-cache-control-迁入-nginx-map-uri)）。
- 不违背 `ADR-0012` 与既有样式不变量：不引入 Service Worker/PWA、第三方 CDN、容器 Brotli 或容器层 HSTS（HSTS 归宿主机外层 TLS 终止层负责）；不启用 SPA Speculation Rules、`font-size-adjust`、全局 `content-visibility: auto`、`@layer base`/`@layer reset`、不将 `PaymentTicket` 减动效旋转改为慢转（见 [Alternative K](#alternative-k-改动既有-css-分层减动效断言或启用不匹配的通用优化项)）；不升级 `tsconfig.app.json` 至 `ES2024`（保持当前 TS 目标稳定）；不在 `html` 添加 `scrollbar-gutter: stable`（避免桌面端滚动条占位缩窄视口影响表格与截图宽度）。

## Open Questions

### Question 1: 宿主机外层反代 Nginx 配置核查与响应头去重归属（部署 PR 2 前运维检查项）

宿主机外层 TLS 终止反代 Nginx 配置不在本仓库内。在部署 **PR 2** 上线前，维护者须在宿主机执行只读 `nginx -T` 确认三项外部前提：

1. **协议头防伪造**：外层反代是否对转发至 `127.0.0.1:8088` 的请求强制覆盖 `X-Forwarded-Proto`（而非透传客户端伪造值）——这是容器后端启用 `server.forward-headers-strategy: native` 的安全前提。
2. **真实客户端 IP 透传头**：外层反代是规范追加 `X-Forwarded-For` 还是单值覆盖 `X-Real-IP $remote_addr`——默认容器侧按 `real_ip_header X-Forwarded-For; real_ip_recursive on;` 落盘；若外层仅单值设置 `X-Real-IP $remote_addr` 且不覆盖 `X-Forwarded-For`，容器侧切换为 `real_ip_header X-Real-IP;` 防止伪造绕过 `/api/ws/` 限流。
3. **基础安全响应头去重归属**：外层反代是否已输出 `X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`、`Permissions-Policy`、`Cross-Origin-Opener-Policy` 或 `Cross-Origin-Resource-Policy`。默认由容器 `deploy/nginx/snippets/security-headers.conf` 统一托管（外层仅保留 HSTS）；若宿主机运维策略要求由外层保留其中部分响应头，则按确定性清单从容器 `security-headers.conf` 中移除对应同名行，避免重复发头。

## Critical User Journeys (CUJs)

### CUJ 1: 跨时区用户完成预约下单与支付倒计时核验

- **Given**: 用户浏览器处于非东八区（如 `UTC` 或 `America/New_York`），存在一笔待支付预约；或医护在非东八区打开预约/排班管理页使用日期快捷筛选。
- **When**: 用户依次查看「我的预约」列表、订单详情页并打开支付凭证弹窗，观察倒计时推进直至超时或支付完成；医护点击「今天」「明天」「未来 7 天」快捷筛选。
- **Then**: 列表、详情与支付弹窗在同一时刻展示完全一致的剩余 `MM:SS` 倒计时与可支付状态，与北京时间无时区偏移；快捷筛选在任意浏览器时区均落到准确的北京时间起止日期。

### CUJ 2: 纯键盘、读屏与高对比度用户完成核心操作

- **Given**: 用户仅使用键盘或配合读屏软件、Windows 高对比度模式访问客户端首页、登录页、医生详情与管理后台表格页。
- **When**: 用户通过 Skip Link 进入主内容区，在首页搜索栏与登录/注册/改密/个人资料表单内完成填写、触发校验错误、切换显隐密码或清空内容、使用浏览器自动填充，打开并操作顶栏用户菜单，通过键盘激活链接导航、滚动后台宽表并预览病历或聊天图片。
- **Then**: 每次路由路径变更后页面标题同步更新为「当前页 | 品牌名」且焦点落入主内容区；校验失败时焦点移至首个错误输入项并关联读屏错误提示，在清空与显隐密码按钮上按回车执行按钮动作而非提交表单；用户菜单关闭后归还焦点且高对比度下输入框焦点环与导航激活态清晰可见；图片灯箱关闭后焦点归还至触发元素。

### CUJ 3: 在线问诊建连与传输安全边界校验

- **Given**: 前后端与容器 Nginx 同步完成传输安全升级；合法用户通过同源浏览器打开在线问诊，同时存在携带旧 `?token=` 握手、非白名单跨源请求或携带恶意 `?redirect=` 参数的登录链接。
- **When**: 合法客户端发起无 query 参数的问诊连接并在建连后完成首帧鉴权；外部非白名单源尝试跨域调用写接口或发起 WS 握手；恶意链接试图诱导登录后跳转外站或登录页自循环。
- **Then**: WS 握手 URL 不含凭据，首帧鉴权通过后正常收发消息与心跳，鉴权/权限终态停止无效重连；携带 `?token=` 的握手直接返 `400` 拒绝，非白名单跨源写请求与 WS 握手返 `403`，异常高频 WS 建连按真实客户端 IP 限流返 `429`，非法 `redirect` 回退至角色默认首页；全部站点入口与静态资源响应携带 6 项基础安全响应头。

--------------------------------------------------------------------------------

## Technical Plan (Architecture)

架构原则：**首屏关键路径与独立工具以零外部依赖方式修复真实缺陷；Element Plus 异步业务层不替换既有组件，仅补充语义、属性与样式；后端与容器 Nginx 传输安全边界同 SHA 原子交付，优先复用 Spring 与 Nginx 原生机制。**

> 仓库专属门禁简注（完整定义见 [AGENTS.md](../../AGENTS.md) 与 [工程规范与门禁说明.md](../工程规范与门禁说明.md)）：
> - **五级验证（`L0`–`L4`）**：`L0` 为本地免 Docker 秒级单测；`L1` 为本地免 Docker 静态检查与全量单测；`L2` 为合并前全量门禁（含 Docker `*IT`、构建包体、diff 覆盖与增量变异）；`L3` 为隔离栈 E2E/WS/截图专项回归；`L4` 为每周定时全量回归工作流（`.github/workflows/scheduled-quality.yml`）。
> - **`style-guard`**（`frontend/tools/style-guard/index.mjs`）：前端样式词法门禁，不支持在受检规则内嵌套语句或前导分号型 at-rule。
> - **Tier-1 变异棘轮**（`.guardrails/mutation-policy.json` / `.guardrails/mutation-baseline.json`）：核心模块双条件门禁公式为 `scorePct >= floor (70%) && (scorePct >= baseline || survived <= baselineSurvived)`。本次改造仅触及 3 个 Tier-1 模块：`paymentDeadline.ts`、`WsHandshakeInterceptor.java`、`ConsultWebSocketHandler.java`（不改动 `http.ts` 与 `demoPreset.ts`）。
> - **注释门禁**（`CommentGuardrailsTest` / `eslint-plugin-comment-guard.mjs`）：默认零注释；文档注释（`<= 16` 行）采用白名单强制制（后端含 `com.yuzhua.security`、`com.yuzhua.websocket` 全部 `public` 非 getter 方法与密封帧根接口，前端含 `http.ts`、`httpError.ts`、`consultSocket.ts`、`idempotencyKey.ts`、`token.ts`、`stores/session.ts`），白名单外文件（含新建 `clinicTime.ts`、`redirect.ts` 及 `toast.ts`、`props`/`config`/子 `record`）禁止写文档注释。
> - **架构与防绕过约束**：`ARCH-04` 禁裸 `Map`/`Object`；`ARCH-06/10` 约束控制器出参密封信封与鉴权路径；`ARCH-07` 零包循环依赖；`ARCH-08` 禁非 `task` 包使用 `@Scheduled`；`check-gate-integrity.mjs` 拦截门禁/测试净删减；`elementPlusLayer()` 在构建期将 Element Plus 样式与首屏 `entry-el.css` 一并包入 `@layer element-plus`。

### 系统分层与传输安全总览

```mermaid
flowchart TD
  subgraph Browser["Client Browser (Baseline 2025 / iOS Safari 18.3+)"]
    Entry["Entry Path (<= 85 KB gz, Zero EP) - ClientLayout popover, Flex toast, LoginForm"]
    Core["Core Utils & Router - clinicTime Asia/Shanghai, redirect allowlist, 38-route title & focus"]
    Biz["Lazy Element Plus Views - 5 forms, 10 scroll-x regions, el-button tag=a links, el-image-viewer focus restore"]
  end

  subgraph Gateway["Container Nginx + Vite Dev Proxy (Atomic with Backend)"]
    Headers["security-headers.conf (6 headers + always) + real_ip + X-Forwarded-Proto allowlist"]
    WsGuard["/api/ws/ rewrite reject ?token= 400 + per-IP limit_conn/limit_req 429 + error_log restored"]
  end

  subgraph Backend["Spring Boot 4.1.3 Backend (JDK 25)"]
    Props["AppProperties.Security (default empty Fail-Closed) + server.forward-headers-strategy: native"]
    Cors["WebMvcConfig (no allowCredentials) + WebSocketConfig (shared same-origin + explicit allowlist)"]
    Ws["WsHandshakeInterceptor (reject ?token= 400) + ConsultWebSocketHandler (AuthFrame 16-frame + sync gate)"]
  end

  Entry --> Gateway
  Core --> Gateway
  Biz --> Gateway
  Gateway -->|"/api/** + validated X-Forwarded-Proto"| Cors
  Gateway -->|"/api/ws/consult (no ?token=)"| Ws
  Props --> Cors
  Props --> Ws
```

### 医院时区与登录重定向边界（Track A · PR 1）

- **医院时区单一叶子模块（`clinicTime.ts`）**：新建零内部依赖工具模块，统一封装基于 `Asia/Shanghai` 的时间戳解析、当前院方日期与 `HH:mm` 时钟（使用 `hourCycle: 'h23'` 防午夜 `24:xx` 导致 `schedule.ts#slotEnded()` 误判全天号源为已结束）、整数日历步进（消除 `+86400000ms` DST 隐患）、面向日期选择器的本地日历 `Date` 转换、院方格式化与星期文案（区分 `short`/`long`）。由 `paymentDeadline.ts`（沿用既有导出签名与 `Math.floor` 向下取整口径）、`format.ts`、`schedule.ts` 及相关前后台视图单向引用，零循环依赖。
- **登录重定向白名单（`redirect.ts`）**：新建独立纯模块校验登录 `redirect` 查询参数——仅允许同源单斜杠站内路径，拦截反斜杠、控制字符、外部协议以及 `/login`、`/admin/login` 自循环，并按客户端/后台隔离 `/admin` 前缀；后台保留医生与管理员按角色默认落点。该模块位于首屏登录链路，虽不受 `eslint.config.js` 的 20 文件禁导条目显式列举（不修改受 `CODEOWNERS` 保护的 `eslint.config.js`），但保持零第三方导入并受 `bundle-budget.mjs` 入口硬门禁守卫。

### 后端、容器 Nginx 与开发代理原子传输安全（Track A · PR 2）

```mermaid
sequenceDiagram
  autonumber
  participant C as ConsultSocket (Browser)
  participant N as Container Nginx (/api/ws/)
  participant O as OriginHandshakeInterceptor (Spring)
  participant I as WsHandshakeInterceptor
  participant H as ConsultWebSocketHandler
  participant T as Daemon Auth Timer

  C->>N: WS Upgrade /api/ws/consult (Origin header, no ?token=)
  alt Query contains token key
    N-->>C: HTTP 400 Bad Request (rewrite phase, before rate limit & upstream)
  else Over per-IP real-IP limit_conn or limit_req
    N-->>C: HTTP 429 Too Many Requests (logged to error_log)
  else Forwarded with validated X-Forwarded-Proto
    N->>O: Proxy Upgrade
    alt Origin not same-origin and not in allowedOrigins
      O-->>C: HTTP 403 Forbidden
    else Origin allowed
      O->>I: Defense-in-depth query check
      I-->>H: Upgrade 101 (unauthenticated session)
      H->>T: Atomically register PENDING gate (cap 256) and schedule 10s timeout
      Note over H: Before AUTH passes, never call registry.open or mark doctor online
      C->>H: First Frame AUTH { token, sessionId? }
      alt Timeout or early disconnect marks CLOSED first
        H->>T: Cancel timer and drop session once
      else Malformed JSON / Non-AUTH / Invalid JWT / Disabled / Admin
        H->>T: Cancel timer, transition to CLOSED
        H-->>C: Close 1008 POLICY_VIOLATION (unauthenticated | unauthorized | forbidden)
        Note over C: Terminal close reason -> state failed (stop reconnect)
      else Valid user or doctor token
        H->>H: Blocking AccountGuard check, then sync re-check not CLOSED and session.isOpen
        H->>H: Bind ATTR_USER, registry.open, mark doctor online
        H-->>C: READY (+ HISTORY and PRESENCE if sessionId valid)
        Note over C: Mark authenticated, reset retry, emit open, start heartbeat, dispatch frame
      end
    end
  end
```

- **天然同源与 Fail-Closed 跨域白名单**：
  - `frontend/vite.config.ts` 移除代理 `changeOrigin: true`（改为 `false`，与容器 Nginx `Host $http_host` 一致），使全部本地开发与 QA 端口与后端天然同源，彻底消除开发态跨源。
  - 后端 `application.yml` 启用 `server.forward-headers-strategy: native` 识别外层经 Nginx 校验透传的协议，令生产 `https://yuzhua-petclinic.top` 天然判定为同源。
  - `AppProperties.Security.allowedOrigins` 与 `application.yml` 默认空列表（生产零配置即 Fail-Closed 仅同源），校验拒绝任意位置 `*`、空白项、非 `http(s)://` 与尾斜杠；`WebMvcConfig` 移除 `.allowCredentials(true)`（全站走 `Authorization: Bearer` 与 `credentials: 'same-origin'`）并在空列表时显式传入空数组覆写 Spring 默认通配；`WebSocketConfig` 复用同一份白名单由 Spring `OriginHandshakeInterceptor` 执行来源校验。
- **单轨 `AuthFrame`（15→16 帧）与并发安全门控**：
  - 握手阶段彻底移除 `?token=`、`Authorization` 预绑与 `?sessionId=`，Nginx `rewrite` 阶段前置拦截 `?token=` 返 `400`，`WsHandshakeInterceptor` 保持无参纵深防御同样返 `400` 且严禁记录凭据值。
  - `ConsultWsClientFrame` 新增 `AuthFrame`（5 类上行 / 11 类下行），单命令重新派生 `contracts/openapi.json` 与 `frontend/src/api/schema.d.ts`。
  - `ConsultWebSocketHandler` 采用紧凑的私有 per-session 同步状态门控（`PENDING -> AUTHENTICATING -> AUTHENTICATED | CLOSED`）与类常量超时（`10s`，配包级测试构造），原子登记并管控全局 256 未鉴权上限：不仅消除鉴权线程与超时线程竞态，而且在阻塞账号状态查询返回后于同步块内复核未 `CLOSED` 且连接仍打开，防止早断连引发僵尸连接或医生在线态泄漏。
  - 前端 `consultSocket.ts` 仅在收到 `READY` 后将连接标记为已鉴权、开放上行消息与确认发送门控、重置重试计数并启动心跳，对鉴权/权限/停用终态停止重连。
- **容器 Nginx 传输安全与基础响应头**：
  - 顶层白名单 `map` 仅放行 `https`/`http` 的 `X-Forwarded-Proto`（其余回落 `$scheme`）；启用回环与 RFC1918/Docker 网桥跳段的 `ngx_http_realip_module` 解析真实客户端 IP，避免外层反代后将全院 WS 并发锁死在单连接池。
  - `location /api/ws/` 启用按真实 IP 限流（连接上限 32 留足单院出口 NAT 余量、突发 20、`429` 状态码）并在前置拦截 `?token=` 后移除 `error_log /dev/null crit;` 恢复故障与限流可观测性。
  - 通过共享片段 `security-headers.conf` 在 `server` 块与全部 5 个含 `add_header Cache-Control` 的 `location` 引入 6 项带 `always` 的基础安全响应头（不含 HSTS，由外层 TLS 终止层负责），并通过静态测试与 `Dockerfile` `RUN nginx -t` 校验。

### 前端无障碍、独立浮层与导航语义化（Track B · PR 3 & PR 4）

- **独立浮层轻量化与交互契约（PR 3）**：
  - **首屏用户菜单（`ClientLayout.vue`）**：给品牌标题补单行截断保持粘性顶栏稳定 `60px` 高度；移除全局 `document` 监听与未实现方向键的 `role="menu"`/`menuitem`；菜单迁原生 `popover="auto"`（通过 `@toggle` 同步 `:aria-expanded`，采用与顶栏右内边距一致的纯 CSS 定位公式），点击项、登出与路由变化时主动关闭。
  - **首屏轻提示（`toast.ts`）**：因全站无 `<dialog>.showModal()` Top Layer 堆叠，不引入 `popover="manual"`；改用普通固定 Flexbox 容器彻底移除布局读取引起的同步重排，按类型区分 `role="alert"`（错误/警告）与 `role="status"`（信息/成功），补齐手动关闭清理定时器与跨测试 `document` 隔离。
  - **图片灯箱焦点归还（`imageViewer.ts`）**：保留既有异步 `<el-image-viewer>` 零首屏开销，仅在打开时同步记录触发元素（带无 DOM 环境守卫）并在关闭时校验在树后归还焦点。
  - **隐藏停轮询**：前后台 30s 未读轮询监听 `visibilitychange`，页面不可见时暂停，切回前台且登录态有效时立即补偿一次。
- **路由标题、焦点、表单与地标（PR 3）**：
  - 为全部 38 条具名叶路由补 `meta.title`，导航完成后结合 `src/brand.ts` 更新 `document.title`，在路径变更且无同页锚点时将焦点移至 `#main-content`（补齐独立登录/注册/404 页主地标）。
  - 管理后台补 Skip Link、导航/面包屑 `<nav>`、`<main>` 与原生账号菜单按钮；修正 6 个页面的跳级/缺失标题；3 处可点击图片补原生 `<button>` 包裹；10 处 `.pc-scroll-x` 宽表容器补键盘可聚焦区域与标签绑定；`/demo/index.html` 将前 3 张图 `<figcaption>` 移入 `<figure>` 并保留内部图片滚区样式。
  - 5 个核心业务表单补全原生表单提交、`autocomplete`/`inputmode`、错误焦点与防重入守卫；登录表单移除拦截回车键的外层监听并改由 `:focus-within` 驱动聚焦样式；补齐 Windows 高对比度模式焦点环/激活态、问诊滚动条 `>= 3:1` 对比度与既有 CSS 清理（保持既有单层 `@layer element-plus` 与减动效规则不变）。
- **全量 URL 导航语义化（PR 4）**：
  - 自定义样式导航项（客户端顶栏登录、用户菜单、底栏 4 Tab、科室网格、后台 KPI 卡片等）直接改为 `<router-link>`；异步业务页的 Element Plus 按钮外观 URL 跳转改用 `<router-link custom v-slot><el-button tag="a">` 渲染真实 `<a>`，保持 `unplugin-vue-components` 按需注入按钮 CSS、**零非首屏样式拷贝至 `entry-el.css`**。
  - 针对 `main.css` 未分层 `a { color: inherit; }` 压过按钮字色的问题，显式拆分 `a.el-button:not(.is-link)` 与 `a.el-button.is-link` 两条未分层规则，防止后台主色链接按钮悬停变透明底白字；同步更新 4 套回归/截图/视频脚本选择器。

--------------------------------------------------------------------------------

## Alternatives Considered

### Alternative A: 以 Baseline Widely Available 为基线（手写旧端兜底或引入 `popover-polyfill`）

- **Pros**: 可覆盖低于 iOS Safari 18.3 的旧版移动端 WebView；动态导入 polyfill 不占首屏同步包体。
- **Cons**: 需并存原生 Popover 与旧式 DOM 定位两套路径，增加分支单测维护面；动态 polyfill 会引入第三方依赖，并在跨海弱网（250–300ms RTT）首次点击菜单时增加脚本往返延迟。
- **Reason for Rejection**: 当前首屏余量有限且项目定位为现代浏览器作品集，维持零外部依赖与单一代码路径收益高于兼容低于基线的旧版本。

### Alternative B: 仅改造前端，不改动后端 CORS 与 WebSocket 鉴权

- **Pros**: 无需改动 Java 代码、WS 帧契约、后端 `*IT` 与 `CODEOWNERS` 受保护的 `OpenApiContractTest.java`。
- **Cons**: 问诊连接仍经 `?token=` 在 URL 暴露 JWT，后端 HTTP CORS 与 WS 仍维持通配 `*` 来源与带凭据跨源反射。
- **Reason for Rejection**: URL 凭据泄漏与通配带凭据 CORS 属于直接传输安全缺陷，按 Track A · PR 2 同 SHA 原子交付即可控制回归半径。

### Alternative C: WebSocket 鉴权采用短时一次性 Ticket（`?ticket=`）或 `Sec-WebSocket-Protocol`

- **Pros**: 一次性 ticket 不改动 15 帧契约与 `OpenApiContractTest.java`；`Sec-WebSocket-Protocol` 无额外 HTTP 往返。
- **Cons**: `Sec-WebSocket-Protocol` 会在 101 响应回显凭据，被浏览器安全实践禁用；`?ticket=` 仍将凭据写入 URL，每次重连在弱网增加一次 HTTP POST RTT，破坏同步 `connect()` 接口并迫使新增签发端点与内存清理表。
- **Reason for Rejection**: 单轨首帧 `AuthFrame` 避免凭据进入 URL 或响应头，保持零额外 HTTP RTT，并由容器 Nginx 按 IP 限流与 Handler 256 上限兜底未鉴权连接风险。

### Alternative D: 将 Element Plus 业务弹窗/抽屉/表格或异步灯箱迁移为原生 HTML 原语

- **Pros**: 减少对组件库局部封装的依赖，统一 DOM 形态。
- **Cons**: 27 处业务 `<el-dialog>`/`<el-drawer>`/`ElMessageBox` 依赖挂载至 `<body>` 的弹出控件，外层改原生 `showModal()` 会因 `inert` 锁死下拉与消息层；`<el-table>` 强套纯 CSS 堆叠会破坏固定操作列与 `tableDensity.ts`（`>= 95%` 覆盖门禁）；`ImageViewerHost.vue` 已在 `App.vue` 异步懒加载（零首屏开销），重写为原生 `<dialog>` 不仅重复实现缩放/拖拽/切图，还与 `v-if` 卸载焦点归还和外部轻提示产生 `inert` 冲突。
- **Reason for Rejection**: 与 Element Plus 运行契约直接冲突或重复造轮子；异步灯箱仅在 `imageViewer.ts` 补焦点归还即可解决无障碍缺陷。

### Alternative E: 引入 `Temporal` + `temporal-polyfill` 处理日期与时区

- **Pros**: 类型语义严格区分 `PlainDate`、`ZonedDateTime` 与 `Duration`。
- **Cons**: `Temporal` 当前属 Limited Availability，需引入量级估算约 `15 KB` min+gz（未实测）的 polyfill；`format.ts` 被首屏静态导入，会直接击穿首屏 `85 KB` gz 硬预算。
- **Reason for Rejection**: 本项目单院固定 `Asia/Shanghai`（无夏令时），零依赖原生 `Intl.DateTimeFormat` + 显式 `+08:00` 解析即可解决全部跨时区缺陷。

### Alternative F: 引入净化库、强制 Trusted Types 或改造认证体系（`HttpOnly` Cookie / Passkeys）

- **Pros**: 在富文本或单域高安全认证场景下提供额外防 XSS 凭据隔离。
- **Cons**: 仓内唯一 `v-html` 位于 `DeptIcon.vue`（纯编译期静态常量 SVG，零用户输入）；Element Plus（`2.14.5`）与 ECharts（`5.6.0`）存在未适配 `TrustedHTML` 的内部 DOM 写入，强开会阻断渲染；宠主端与管理后台同浏览器并行登录及浏览器回归依赖 `localStorage`，迁 Cookie 或 Passkeys 需重写全栈认证体系且与 `/demo` 定位冲突。
- **Reason for Rejection**: 与当前真实攻击面、双端并行登录需求不匹配。

### Alternative G: 同步实施暗色模式（`light-dark()`）

- **Pros**: 跟随系统配色偏好提供暗色界面。
- **Cons**: 需新增 Element Plus 暗色变量包、重标定 10 套科室插画与图表对比度并重建全部 32 张截图基线。
- **Reason for Rejection**: 改动面足以独立立项，不与本次正确性与安全改造混在一起。

### Alternative H: 导航语义化采用向首屏 `entry-el.css` 复制 EP 变体或新建 `ActionLink.vue` 包装组件

- **Pros**: 异步路由无需写 `<router-link custom v-slot>` 模板样板。
- **Cons**: 把 4 组仅异步页使用的按钮变体抄进 `entry-el.css` 会挤占首屏预算并形成脱离 `theme-chalk` 的人工分叉样式；新建 `ActionLink.vue` 需重复映射 `ElButton` 全部 props 且若被首屏文件误导会反向带入组件库 CSS。
- **Reason for Rejection**: 已安装的 `element-plus@2.14.5` 原生支持 `<el-button tag="a">`，直接配合 `<router-link custom v-slot>` 即可零首屏增量、零新增包装组件输出语义 `<a>`。

### Alternative I: 引入高摩擦前端原语重写或跨层微优化

- **Pros**: 与通用前端检查清单中的新特性条目逐项对齐。
- **Cons**: ① `startViewTransition` 重复已有 `RouteProgressBar` 且缺少全局加载状态源；② `document.ariaNotify` 仅 Chrome 支持，重复标准 ARIA live 区域并迫使扩充 `env.d.ts`；③ 全站零处 `showModal()`，`toast.ts` 上 `popover="manual"` 徒增样式与测试复杂度；④ `http.ts` 既有 17 行 `AbortController` 无泄漏且受 Tier-1 Stryker 保护，换 `AbortSignal.timeout()` 或加零调用方 `signal` 与跨 5 层 `priority: 'low'` 投入产出倒挂；⑤ `DeptIcon.vue` 拆 10 份模板分支裂开单一数据源且 Vue `hoistStatic` 底层仍走 `innerHTML`；⑥ 删全局减动效会暴露异步页 EP 动画，局部 5 变量 `rem` 与固定 `64px` 底栏冲突；⑦ 6 处数组/属性写法替换、未实测 `build.target` 与 `wsAuthTimeoutSeconds` 多层配置均与核心缺陷无因果关系。
- **Reason for Rejection**: 均为过度设计或无实证支撑的微改，裁剪后大幅缩小变更面、首屏增量与 Tier-1 变异门禁风险。

### Alternative J: 本期建设构建期正则 CSP 流水线或将 `Cache-Control` 迁入 Nginx `map $uri`

- **Pros**: 理论上可通过单点 `server` 块发头并提前产出 Report-Only CSP。
- **Cons**: 把 `Cache-Control` 从 5 个 `location` 迁入全局 `map $uri` 强依赖 `try_files` 内部重写且有干扰后端 `/api/uploads/**` 缓存风险；在未实测 32 页 Element Plus / ECharts 运行时 `<style>` 行为前，建设无上报端点的正则 CSP 提取流水线存在截断脆性且无法切强制模式。
- **Reason for Rejection**: 本期以 6 处 `include` + 静态测试确定性交付 6 项基础安全头，待 Playwright 32 页 `securitypolicyviolation` 实测后再设计可强制执行的 CSP。

### Alternative K: 改动既有 CSS 分层、减动效断言或启用不匹配的通用优化项

- **Pros**: 贴合通用 CSS 分层与性能教程中的示例写法。
- **Cons**: 将 `main.css` 装入 `@layer base` 会被 scoped `StatusChip.vue` 覆盖；在 `main.css` 顶层声明 `@layer element-plus, reset;` 会因 `main.ts` 先导 `entry-el.css` 导致层序倒置并触发 `style-guard` 分号解析限制；将 `.ticket-spinner` 减动效改慢转会击穿 `payment-ticket.browser.mjs` 断言；全站使用系统字体且为 SPA，Speculation Rules、`font-size-adjust` 与全局 `content-visibility: auto` 收益不匹配。
- **Reason for Rejection**: 经源码核查直接破坏既有样式/门禁不变量或不符合本项目形态。

### Alternative L: 维持 Vite `changeOrigin: true` 并于 `application.yml` 默认 5 个本地开发源

- **Pros**: 无需修改 `frontend/vite.config.ts`。
- **Cons**: 生产 Docker 镜像直接加载 `application.yml` 且 `deploy.yml` 不同步宿主机 `compose.yaml`，默认内置本地开发源会让生产环境在零配置时 Fail-Open 放行 5 个 `localhost` 跨源请求，同时仍需手工枚举 Vite 顺延端口（如 `5174`、`5197`）。
- **Reason for Rejection**: 移除 `changeOrigin: true` 从根因消除开发态跨源，使生产配置默认空列表即可安全 Fail-Closed。

--------------------------------------------------------------------------------

## Non-Functional Requirements

### Security & Privacy

- **同源校验与 Fail-Closed 白名单**：后端默认空跨域白名单，仅放行反代协议对齐后的同源请求；任意自定义跨域源经 Bean Validation 拒绝通配 `*`、空白、非 `http(s)://` 与尾斜杠，HTTP CORS 移除 `allowCredentials(true)`。
- **凭据防泄漏与未鉴权连接防护**：WS 握手彻底剔除 URL `?token=`，由容器 Nginx `rewrite` 阶段与后端 `WsHandshakeInterceptor` 双层返 `400` 拦截且严禁记录凭据值；未鉴权连接受真实客户端 IP 限流（单 IP 并发 32、速率 `10r/s` 突发 20、`429`）与后端全局 256 上限约束，10s 未鉴权自动关闭且鉴权通过前不注册连接表、不广播医生上线。
- **重定向与基础安全响应头**：双端登录 `redirect` 统一走单斜杠站内白名单校验；容器 Nginx 全部路径下发 6 项带 `always` 的基础安全响应头（HSTS 归宿主机外层 TLS 终止层负责）。

### Performance & Latency

- **首屏包体预算**：维持 `dist/index.html <= 14 KB` gz、入口关键路径 `<= 85 KB` gz（基线 `76.81 KB`，余量 `8.19 KB`；因已裁剪 `toast.ts` Popover、`entry-el.css` 非首屏变体复制与 `DeptIcon.vue` 模板拆分，新增入首包仅限 `clinicTime.ts`、`redirect.ts`、38 条短路由标题与少量高对比度 CSS，预计增量 `< 3 KB` gz，实施后以 `npm run bundle-budget` 实测为准；若接近上限可优先压缩路由标题映射表并复核无意外依赖引入）。
- **渲染与网络开销**：`toast.ts` 迁固定 Flexbox 消除同步重排；小头像/徽标补显式尺寸与 `NoticeDetail` 封面设 `16 / 9` 降低 CLS；前后台 30s 轮询在页面隐藏时暂停；WS 首帧鉴权保持零额外 HTTP RTT。

### Rollout & Rollback

- **按轨道分批交付与真实回滚边界**：本次改造零数据库 Schema 变更。PR 1、PR 3、PR 4 均仅含前端/脚本改动，可独立合入与按 Git 提交回滚；**PR 2 为后端与容器 Nginx 同 SHA 原子交付**，因 `deploy.yml` 同次构建发布 `yuzhua-backend` 与 `yuzhua-web`，合入或回滚 PR 2 必须双镜像同进同退——PR 2 后端生效期间严禁单独回滚容器 Nginx 的 `X-Forwarded-Proto` 透传。
- **PR 2 上线前置与冒烟核查**：部署 PR 2 前须先完成 [Question 1](#question-1-宿主机外层反代-nginx-配置核查与响应头去重归属部署-pr-2-前运维检查项) 的宿主机只读 `nginx -T` 审计。因 `deploy.yml` 不同步宿主机 `compose.yaml`，生产默认空 `allowedOrigins` 在不改宿主机配置时即安全同源生效；仅需额外自定义跨域源时再手动同步宿主机 `compose.yaml` 与 `.env`。上线后须手工补做带 `Origin: https://yuzhua-petclinic.top` 的写接口与 WS 握手核验（现有 `deploy.yml` 冒烟仅测无 `Origin` 的 `GET`）。
- **PR 2 WS 协议切换窗口**：滚动更新时 `backend` 先于 `web` 切新版本。存量已打开的旧版问诊页重连携带 `?token=` 时会被新 Nginx/后端直返 `400`（不升 101、不占 256 槽位），退避重试 4 次后进入 `failed` 终态，刷新加载新静态包即恢复。

--------------------------------------------------------------------------------

## Risks & Limits

- **低于 Baseline 2025 浏览器的退化边界**
  - *风险 / 边界*：在低于 Baseline 2025（如 Safari `< 17.0` 或旧版 WebView）不支持原生 `popover` 的内核上，首屏顶栏用户菜单无法按 Top Layer 展开。
  - *缓解与约束*：本项目明确锚定 Baseline 2025（统一以 iOS Safari 18.3+ 为基准），不为低于基线的内核提供 polyfill。
- **WS 单实例内存注册表与高并发限流边界**
  - *风险 / 边界*：`ConsultSocketRegistry` 与 `pendingAuths` 为单实例内存态，不支持多副本水平扩展；若外部多 IP 分布式发起未鉴权 WS 升级，仍可能触及全站 256 上限；跨海极差弱网下 `10s` 首帧鉴权超时存在偶发超阈可能。
  - *缓解与约束*：当前作品集定位单节点部署（未来若演进多副本须将在线注册与推送迁至 Redis Pub/Sub）；单 IP 并发 32 与速率 `10r/s` 兼顾医院内网出口 NAT 余量与单源防护；客户端对 `auth timeout` 与 `too many pending sessions` 保留 4 次指数退避重连。
- **宿主机外层代理配置漂移风险**
  - *风险 / 边界*：若宿主机外层 Nginx 未强制覆盖 `X-Forwarded-Proto` 或未正确传递 `X-Forwarded-For`/`X-Real-IP`，可能引发协议头伪造或单 IP 限流误伤/绕过；若外层已输出同名安全头且未去重，可能导致重复头或策略取严交集。
  - *缓解与约束*：部署 PR 2 前严格执行 [Question 1](#question-1-宿主机外层反代-nginx-配置核查与响应头去重归属部署-pr-2-前运维检查项) 的宿主机只读 `nginx -T` 检查表，并在 `compose.yaml` 保持容器端口仅绑定 `127.0.0.1:8088`。
- **倒计时最后 1 秒显示取舍与 Tier-1 变异棘轮**
  - *风险 / 边界*：统一保留 `paymentDeadline.ts` 的 `Math.floor` 向下取整口径后，在最后 `0 < remainMs < 1000` 期间会出现界面显示 `00:00` 但支付按钮仍可点击的 1 秒边界毛刺；同时 PR 1/PR 2 触及 3 个 Tier-1 变异门禁模块（`paymentDeadline.ts`、`WsHandshakeInterceptor.java`、`ConsultWebSocketHandler.java`），PIT 排除 `*IT` 与 `contract.*`。
  - *缓解与约束*：保留 `Math.floor` 属于为兼容既有单测与 `paymentDeadline.ts` 变异基线的显式取舍；后端 WS 鉴权解析与同步门控须拆分为纯单测可直接覆盖的辅助逻辑，由 `WsHandshakeInterceptorTest` 与 `ConsultWebSocketHandlerTest` 杀伤新增变异体。

--------------------------------------------------------------------------------

## Additional Resources

- 仓库工程规范与门禁：[AGENTS.md](../../AGENTS.md)、[工程规范与门禁说明.md](../工程规范与门禁说明.md)
- 接口与部署文档：[接口文档.md](../接口文档.md)、[部署步骤.md](../部署步骤.md)
- 历史架构决策与前置设计：[0012-frontend-cold-start-and-asset-delivery.md](../adr/0012-frontend-cold-start-and-asset-delivery.md)、[0013-code-quality-types-and-architecture-guardrails.md](../adr/0013-code-quality-types-and-architecture-guardrails.md)、[frontend-cold-start-optimization.md](./frontend-cold-start-optimization.md)、[frontend-skeleton-and-ux-refactoring.md](./frontend-skeleton-and-ux-refactoring.md)
- 外部规范参考：设计前置审计参考外部 `modern-web-guidance` 前端最佳实践检索技能（非仓内脚本或 CI 工具链）

## Future Improvements

- **基于 Playwright 实测的可强制 CSP 策略**：对运行中的容器栈执行覆盖全 32 页（含 Element Plus `2.14.5` 与 ECharts `5.6.0` 异步路由）的 `securitypolicyviolation` 监听，实证是否存在动态 `<style>` 注入后，再补齐完整的 SPA 与 `/demo/` CSP 指令矩阵（明确放行 `/demo/` 5 处 `data:image/gif` 的 `img-src 'self' data: blob:`、区分 SPA 行内 `:style` 的 `style-src-elem` 与 `style-src-attr 'unsafe-inline'`、`connect-src 'self'` 及隔离 `/api/swagger-ui/`），并评估是否直接强制执行。
- **升级 `style-guard` CSS 解析器**：将 `frontend/tools/style-guard/index.mjs` 升级为可消费语句型 `@...;` 与嵌套块的状态机/AST 解析器（保持 `>= 95%` 覆盖率），解除受检选择器内禁用原生 CSS Nesting 的限制。
- **暗色模式专项立项**：独立评估 Element Plus 暗色样式增量、10 套科室插画对比度重标定及 32 张暗色截图基线。
- **认证与多副本演进**：按需独立评估 `tsconfig.app.json` 升级 `ES2024`（`Map.groupBy`）、单域 `HttpOnly` Cookie + CSRF、WebAuthn Passkeys 及 WS Redis Pub/Sub 水平扩展。

--------------------------------------------------------------------------------

## Detailed Implementation Plan

> 遵循 [AGENTS.md](../../AGENTS.md) 规矩三红灯先行 TDD 与五级分层验证（PR 周期执行 `L0 -> L1 -> L2 -> L3`，`L4` 由周级定时工作流承担）。以下按 **双轨 4 个可独立构建的原子 PR** 列出全部精确仓库相对路径、改动动作 `(Create)`/`(Modify)`/`(Regenerate)`、实现细则与验收检查点。

---

### PR 1（Track A）：医院时区单一源与登录跳转校验（15 个文件：4 Create，11 Modify，零布局样式与后端契约变动）

- **前置依赖**：无。
- **检查点**：
  - L0：`cd frontend && npm run test:fast`
  - L1：`cd frontend && npm run api:check && npm run typecheck && npm run lint && npm run style-guard && npm run deadcode && npm run test:coverage`
  - 跨时区验证：`cd frontend && TZ=UTC node --test tests/business-rules.test.mjs tests/schedule-time.test.mjs`
  - L2：`cd frontend && npm run verify && npm run test:lcov-report` + TS diff 覆盖率 `>= 80%` + Stryker（`paymentDeadline.ts` 基线 `76.11%`，存活 `<= 16`）+ `node frontend/tests/payment-ticket.browser.mjs`。

#### PR 1 目标文件（15 个）

1. **`frontend/src/utils/clinicTime.ts` (Create — 零内部依赖叶子模块；非 JSDoc 白名单，禁止写 `/** ... */`)**
   - `parseClinicTimestamp(raw: string | Date | number): number`：带 `Z` / `[+-]HH:mm` / `[+-]HHmm` 直接按瞬时解析；纯日期 `YYYY-MM-DD` 补 `T00:00:00+08:00`；无偏移日期时间规范化为 `T...+08:00`；非法入参返回 `NaN`。
   - `clinicNow(nowMs?: number): { date: string; hhmm: string }`：强制 `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })` 输出 `YYYY-MM-DD` 与 `HH:mm`（显式将 `hour === '24'` 归一为 `'00'`，防止 `schedule.ts#slotEnded()` 在北京时间 `00:00–00:59` 误判全天号源已结束）。
   - `clinicToday(nowMs?: number): string`：返回 `clinicNow(nowMs).date`。
   - `addClinicDays(dateStr: string, offsetDays: number): string`：拆分 `YYYY-MM-DD` 经 `Date.UTC(y, m - 1, d + offsetDays)` 计算，返回 `YYYY-MM-DD`（消除 `+86400000ms` DST 隐患）。
   - `clinicDateToLocalDate(dateStr: string): Date`：拆分 `YYYY-MM-DD` 返回浏览器本地日历 `new Date(y, m - 1, d)`，供 `<el-date-picker value-format="YYYY-MM-DD">` 的 `shortcuts` 在任意浏览器时区下正确格式化为对应北京时间日期字符串。
   - `formatClinicDateTime(raw: string | Date | number | null | undefined, kind: 'date' | 'datetime' | 'clock'): string`：按 `Asia/Shanghai` 分别输出 `YYYY-MM-DD`、`YYYY-MM-DD HH:mm`、`HH:mm`，空或非法值返回 `''`。
   - `weekdayLabel(dateStr: string | null | undefined, style: 'short' | 'long' = 'short'): string`：基于 `Date.UTC` 星期下标映射 `'short'` = `['周日','周一','周二','周三','周四','周五','周六']`、`'long'` = `['星期日','星期一','星期二','星期三','星期四','星期五','星期六']`，非法日期返回 `''`。
2. **`frontend/src/utils/paymentDeadline.ts` (Modify — Tier-1 基线 `76.11%`，存活 `<= 16`；非 JSDoc 白名单)**
   - 保持既有全部导出签名与 `Math.floor` 向下取整口径不变；`parsePayDeadlineMs` 委托 `./clinicTime.ts#parseClinicTimestamp`。
3. **`frontend/src/utils/format.ts` (Modify — 非 JSDoc 白名单)**
   - 保持既有 10 个导出签名不变（不重导出 `weekdayLabel`，防止视图直导 `clinicTime.ts` 时触发 `knip` 死代码报错）；相对值导入显式带 `.ts` 扩展名（`./clinicTime.ts`、`./paymentDeadline.ts`）。
   - `canPay` 委托 `paymentDeadline.ts#canSubmitPayment`；`today()` 委托 `clinicToday()`；`dayLabel` 使用 `clinicToday()` / `addClinicDays` + `weekdayLabel(date, 'short')`；`toDate` 返回 `formatClinicDateTime(v, 'date')`（空返 `''`），`toDateTime` 与 `toClock` 保留空态回退 `formatClinicDateTime(...) || '—'`；`since()` 使用 `parseClinicTimestamp`（遇 `NaN` 返回 `''`，保持负差值钳制）。
4. **`frontend/src/utils/schedule.ts` (Modify — 非 JSDoc 白名单)**
   - 保持导出签名 `LocalNowClock { readonly date: string; readonly hhmm: string }` 与 `localNow(date: Date = new Date())` 不变，内部委托 `./clinicTime.ts#clinicNow(date.getTime())`。
5. **`frontend/src/views/client/components/PaymentTicket.vue` (Modify — 受 `payment-ticket.browser.mjs` 32 场景约束)**
   - `L25-28` 倒计时与可支付判定改用 `paymentDeadline.ts`（统一 `Math.floor` 口径）；`L102` logo 补 `width="25" height="25" decoding="async"`；`L104,127-129` 补 `type="button"`（`L127`「查看预约」仅执行 `@click="close"` 保持 `<button>`）；`L171` 减动效规则保持不变。
6. **`frontend/src/views/client/OrderDetail.vue` (Modify)**
   - `L98` 星期解析改调 `weekdayLabel(date, 'short')`（从 `@/utils/clinicTime` 导入）。
7. **`frontend/src/views/admin/Appointments.vue` (Modify)**
   - `L50-54` 3 项日期 `shortcuts`（今天 / 明天 / 未来 7 天）改用 `clinicDateToLocalDate(clinicToday())` 与 `addClinicDays` 构造 `[Date, Date]`；`L138` 星期解析改调 `weekdayLabel(date, 'long')`；`L150-156` `showWeek()` 改用 `[clinicToday(), addClinicDays(clinicToday(), 6)]`。
8. **`frontend/src/views/admin/Schedules.vue` (Modify)**
   - `L66-69` 2 项日期 `shortcuts`（今天 / 未来 7 天）改用 `clinicDateToLocalDate(clinicToday())` 与 `addClinicDays` 构造 `[Date, Date]`。
9. **`frontend/src/views/admin/MySchedule.vue` (Modify)**
   - `L32` 星期解析改调 `weekdayLabel(date, 'long')`。
10. **`frontend/src/utils/redirect.ts` (Create — 零内部依赖纯模块；非 JSDoc 白名单，禁止写 `/** ... */`)**
    - 导出 `resolveSafeRedirect(raw: unknown, side: 'client' | 'admin', fallback: string): string`：校验单 `/` 开头、无反斜杠与控制字符、经 `new URL(trimmed, 'https://yuzhua.invalid')` 核验 `origin === 'https://yuzhua.invalid'`、拒绝 `/login` 与 `/admin/login` 自循环；`side === 'admin'` 要求匹配 `/^\/admin(?:\/|\?|#|$)/`，`side === 'client'` 排除该前缀，不满足则返回 `fallback`。
11. **`frontend/src/views/client/Login.vue` (Modify)**
    - `L18-19` 调用 `resolveSafeRedirect(route.query.redirect, 'client', '/')`。
12. **`frontend/src/views/admin/Login.vue` (Modify)**
    - `L17-18` 保留按角色分流 `const fallback = vo.role === 'DOCTOR' ? '/admin/appointments' : '/admin/dashboard'`，调用 `resolveSafeRedirect(route.query.redirect, 'admin', fallback)`。
13. **`frontend/tests/business-rules.test.mjs` (Modify)**
    - `L25` 改为显式 `+08:00` 基准时间；补充 `parseClinicTimestamp`（`Z`/偏移/纯日期/无偏移/非法）、`clinicNow` 午夜 `00:05 Asia/Shanghai` 防 `24:xx`、`clinicDateToLocalDate`、以及 `format.ts` 全方法（含 `toDateTime`/`toClock` `'—'` 兜底与 `since()` `NaN` 兜底）单测。
14. **`frontend/tests/schedule-time.test.mjs` (Create)**
    - 验证 `schedule.ts#localNow`（含午夜 `00:05`）、`slotEnded()` 与 `groupSlotsByDate` 在 `TZ=UTC` 下一致。
15. **`frontend/tests/redirect.test.mjs` (Create)**
    - 验证外链、`//evil.com`、反斜杠、控制字符、`/login` 与 `/admin/login` 循环、双端 `/admin` 隔离与合法带 query/hash 站内路径。

---

### PR 2（Track A）：后端、容器 Nginx 与 Vite 代理原子传输安全（34 个文件：3 Create，29 Modify，2 Regenerate）

- **前置依赖**：部署上线前完成 [Question 1](#question-1-宿主机外层反代-nginx-配置核查与响应头去重归属部署-pr-2-前运维检查项) 宿主机只读 `nginx -T` 审计。
- **原子同提交边界**：后端 WS 帧契约 + `OpenApiContractTest.java`（唯一 `CODEOWNERS` 文件）+ 派生契约 + 后端 CORS/WS 处理器 + `consultSocket.ts` + 容器 Nginx（`$forwarded_proto` / real-ip / `/api/ws/` 限流与前置 `400` / 6 项基础安全头）+ `vite.config.ts` `changeOrigin: false` + 全部测试与 L3 WS 脚本须在同一 PR 合入，确保 `deploy.yml` 同 SHA 原子发布 `backend` 与 `web`。
- **检查点**：
  - 契约派生：`cd backend && mvn test -Dtest=OpenApiContractTest -Dopenapi.update=true && cd ../frontend && npm run api:gen`（锁定 LF）
  - 后端 L1/L2：`cd backend && mvn --batch-mode --no-transfer-progress verify` + PIT（`WsHandshakeInterceptor` 基线 `95.23%` 存活 `<= 1`、`ConsultWebSocketHandler` 基线 `82.24%` 存活 `<= 19`）
  - 前端与网关 L1/L2：`cd frontend && npm run verify && npm run test:lcov-report` + `docker compose config -q` + diff 覆盖率 `>= 80%`
  - L3 全栈自检：`docker compose up -d --build --wait`（内含 `RUN nginx -t`）+ `curl -I` 全路径响应头核查 + 4 个 L3 WS 脚本回归。

#### PR 2 目标文件（34 个）

**后端主源码（9 个 Modify）**

1. **`backend/src/main/java/com/yuzhua/props/AppProperties.java` (Modify — 数据载体包禁止 Javadoc，遵循 `CommentGuardrailsTest.java:110-111`)**
   - 新增 `@Valid private Security security = new Security();`（含 getter/setter）。`Security` 仅定义 `private List<String> allowedOrigins = new ArrayList<>();`（默认空列表，Fail-Closed 仅放行同源）及 `@AssertTrue(message = "yuzhua.security.allowed-origins 不能包含通配符、空白、非 http(s) 前缀或尾斜杠") public boolean isAllowedOriginsValid()`（空列表返回 `true`；非空时拒绝任意位置 `*`、空白项、非 `http://`/`https://` 前缀及以 `/` 结尾）。
2. **`backend/src/main/resources/application.yml` (Modify — 生产容器镜像加载此文件)**
   - `server` 下新增 `forward-headers-strategy: native`；`yuzhua` 下新增 `security.allowed-origins: ${YUZHUA_ALLOWED_ORIGINS:}`（默认空列表）。
3. **`backend/src/main/resources/application-example.yml` (Modify)**
   - 同步补充 `server.forward-headers-strategy: native` 与 `yuzhua.security.allowed-origins: ${YUZHUA_ALLOWED_ORIGINS:}`。
4. **`backend/src/main/java/com/yuzhua/config/WebMvcConfig.java` (Modify — 禁止 Javadoc)**
   - `L62-69` 将 `.allowedOriginPatterns("*")` 改为 `.allowedOrigins(props.getSecurity().getAllowedOrigins().toArray(String[]::new))`（空列表时显式传 `new String[0]` 覆盖 Spring `applyPermitDefaultValues()` 默认 `*`，不跳过 `addMapping("/**")`），并删除 `L68` `.allowCredentials(true)`。
5. **`backend/src/main/java/com/yuzhua/config/WebSocketConfig.java` (Modify — 禁止 Javadoc)**
   - 注入 `AppProperties props`，将 `L30` `.setAllowedOriginPatterns("*")` 改为 `.setAllowedOrigins(props.getSecurity().getAllowedOrigins().toArray(String[]::new))`（由 Spring 内置 `OriginHandshakeInterceptor` 自动放行同源与显式跨域白名单），同步更新 `L29` 注释。
6. **`backend/src/main/java/com/yuzhua/security/WsHandshakeInterceptor.java` (Modify — 强制 `<= 16` 行 Javadoc；Tier-1 基线 `95.23%`，存活 `<= 1`)**
   - 改为无参构造器（移除 `JwtUtils`、`AccountGuard` 依赖及无引用常量 `ATTR_SESSION_ID` `L35`，保留 `ATTR_USER = "loginUser"` `L34`）；`beforeHandshake` 唯一职责为检查 query 参数键名，存在 `token` 键（严禁记录其值）即设置 HTTP `400 Bad Request` 并返回 `false`，其余放行进入单轨首帧 `AUTH`。同步更新类级 Javadoc。
7. **`backend/src/main/java/com/yuzhua/consult/ws/ConsultWsClientFrame.java` (Modify — 根接口更新 Javadoc，子 `record` 禁写 Javadoc)**
   - 更新类级 Javadoc（4→5 类上行帧），`@JsonSubTypes` 与 `permits` 追加 `AuthFrame`（`name = "AUTH"`），声明 `@JsonIgnoreProperties(ignoreUnknown = true) record AuthFrame(String token, @Nullable Long sessionId) implements ConsultWsClientFrame {}`。
8. **`backend/src/main/java/com/yuzhua/config/OpenApiConfig.java` (Modify — 禁止 Javadoc)**
   - `L165-170` 注册 `clientFrames.put("AUTH", ConsultWsClientFrame.AuthFrame.class)`。
9. **`backend/src/main/java/com/yuzhua/websocket/ConsultWebSocketHandler.java` (Modify — 强制类级与全部 `public` 非 getter 方法 `<= 16` 行 Javadoc；Tier-1 基线 `82.24%`，存活 `<= 19`；`ARCH-08` 禁 `@Scheduled`)**
   - 实现 `DisposableBean`；沿用既有 `AccountGuard`（`L59`），构造器仅新增 `JwtUtils`，并提供包级测试构造器重载接收 `long authTimeoutMs`（生产注入构造器使用类常量 `DEFAULT_AUTH_TIMEOUT_MS = 10_000L`）；同步更新类级 Javadoc（`L36-37` 五类上行含 `AUTH`）、`afterConnectionEstablished` Javadoc（`L61-65`）、`handleTextMessage` Javadoc（`L91`），并为新增 `public void destroy()` 补 `<= 16` 行 Javadoc。
   - 内部声明紧凑私有同步门控类 `PendingAuth`（状态枚举 `PENDING -> AUTHENTICATING -> AUTHENTICATED | CLOSED`，持有 `ScheduledFuture<?>`）、`ConcurrentHashMap<String, PendingAuth> pendingAuths`、`AtomicInteger pendingCount`（上限 `MAX_UNAUTHENTICATED_SESSIONS = 256`）与 daemon `ScheduledExecutorService`（线程名 `ws-auth-timeout`）。
   - `afterConnectionEstablished`：先原子递增校验 `<= 256`（超限递减并以 `POLICY_VIOLATION.withReason("too many pending sessions")` 关闭），再经 `pendingAuths.compute(session.getId(), ...)` 原子入表并调度超时任务（超时回调同步检查若仍为 `PENDING` 则转 `CLOSED`、移除并递减计数、以 `POLICY_VIOLATION.withReason("auth timeout")` 关闭）。
   - `handleTextMessage`：未鉴权会话走独立私有辅助方法（保持 `MethodLength <= 60`、`NestedIfDepth <= 2`）：在 `PendingAuth` 同步块内仅当状态为 `PENDING` 时转 `AUTHENTICATING` 并取消超时任务（否则直接返回）；在独立未鉴权 `JsonNode` 解析方法（仿 `L134-141`，归一化小写 `"auth"`、解析可选 `sessionId`）中校验 `token` 字段为非空文本，畸形 JSON 或非 `AUTH` 以 `POLICY_VIOLATION("unauthenticated")` 关闭；经 `jwtUtils.parse(jwtUtils.strip(token))` 解析，空/无效 JWT 以 `POLICY_VIOLATION("unauthorized")` 关闭、`ADMIN` 以 `POLICY_VIOLATION("forbidden")` 关闭；执行阻塞 `accountGuard.active(user)`，非活跃以 `POLICY_VIOLATION("unauthorized")` 关闭；**返回 `true` 后重新进入 `PendingAuth` 同步块复核状态仍为 `AUTHENTICATING` 且 `session.isOpen()`**，满足则置 `AUTHENTICATED`、移出 `pendingAuths` 并递减计数，随后绑定 `ATTR_USER`、调用 `registry.open(conn)`、标记医生上线、发 `READY`，若 `authFrame.sessionId() != null` 复用既有 `subscribe(conn, id)`（沿用其无效/越权报错语义）；若期间已被断连标为 `CLOSED` 则直接放弃登记。已鉴权会话重复收到 `AuthFrame` 返回 `ErrorFrame("连接已完成鉴权，无需重复发送 AUTH")`；已鉴权后在后续消息检出 `accountGuard.active == false` 保持既有 `'account disabled'` 关闭路径。
   - `afterConnectionClosed`：若存在 `PendingAuth`，同步块内将 `PENDING`/`AUTHENTICATING` 标为 `CLOSED`、取消超时任务、移出 `pendingAuths` 并递减计数后直接返回（不触碰 `registry`）。`destroy()` 遍历取消全部待鉴权任务并 `shutdownNow()` 线程池。

**派生契约（2 个 Regenerate — 严禁手改，锁定 LF）**

10. **`contracts/openapi.json` (Regenerate)**：由 `OpenApiContractTest -Dopenapi.update=true` 生成。
11. **`frontend/src/api/schema.d.ts` (Regenerate)**：由 `npm run api:gen` 生成。

**容器 Nginx、Compose、环境模板与 Vite 代理（1 Create，5 Modify）**

12. **`deploy/nginx/snippets/security-headers.conf` (Create)**
    - 声明 6 条带 `always` 的基础安全响应头：`X-Content-Type-Options "nosniff" always;`、`X-Frame-Options "DENY" always;`、`Referrer-Policy "strict-origin-when-cross-origin" always;`、`Permissions-Policy "camera=(), geolocation=(), microphone=()" always;`、`Cross-Origin-Opener-Policy "same-origin-allow-popups" always;`、`Cross-Origin-Resource-Policy "same-origin" always;`（不含 HSTS）。
13. **`deploy/nginx/default.conf` (Modify)**
    - 顶层（`http` 上下文）新增：`map $http_x_forwarded_proto $forwarded_proto { ~*^https$ https; ~*^http$ http; default $scheme; }`、`limit_conn_zone $binary_remote_addr zone=ws_conn:10m;`、`limit_req_zone $binary_remote_addr zone=ws_req:10m rate=10r/s;`。
    - `server` 块顶部新增：`server_tokens off;`、`set_real_ip_from 127.0.0.1;`、`set_real_ip_from 10.0.0.0/8;`、`set_real_ip_from 172.16.0.0/12;`、`set_real_ip_from 192.168.0.0/16;`、`real_ip_header X-Forwarded-For;`、`real_ip_recursive on;` 及 `include /etc/nginx/snippets/security-headers.conf;`。
    - 在全部 5 个含 `add_header Cache-Control` 的 `location`（`/assets/`、`= /index.html`、`= /demo-preload.json`、`/demo/agent-assets/`、`/demo/`）显式追加 `include /etc/nginx/snippets/security-headers.conf;`（其中 `/demo-preload.json` 为构建期生成的 `/demo` 预热清单，`/demo/agent-assets/` 为落地页静态配图目录）。
    - `location /api/ws/`（`L46-61`）：顶部加 `if ($args ~* "(^|&)token(=|&|$)") { return 400; }`，移除 `L50` `error_log /dev/null crit;` 并更新 `L46/49` 过期注释；启用 `limit_conn ws_conn 32; limit_conn_status 429;` 与 `limit_req zone=ws_req burst=20 nodelay; limit_req_status 429;`；`L56` 与 `location /api/` `L75` 改用 `proxy_set_header X-Forwarded-Proto $forwarded_proto;`。
14. **`deploy/web/Dockerfile` (Modify)**
    - 拷贝 `deploy/nginx/snippets/` 至 `/etc/nginx/snippets/` 并追加 `RUN nginx -t`（依靠既有 `resolver 127.0.0.11` 与 `$backend_upstream` 离线校验通过）。
15. **`compose.yaml` (Modify)**
    - `backend.environment` 追加可选透传 `YUZHUA_ALLOWED_ORIGINS: ${YUZHUA_ALLOWED_ORIGINS:-}`（不硬编码生产域名）。
16. **`.env.example` (Modify)**
    - 新增可选 `YUZHUA_ALLOWED_ORIGINS` 说明注释（默认留空仅同源）。
17. **`frontend/vite.config.ts` (Modify)**
    - `L99` 将代理 `changeOrigin: true` 改为 `changeOrigin: false`（保留浏览器 `Host`，令本地 `5173`/`5174`/`5197` 天然同源）。

**前端 WS 客户端（1 个 Modify）**

18. **`frontend/src/utils/consultSocket.ts` (Modify — JSDoc 白名单 `<= 16` 行，无类型标注)**
    - 同步更新 `L8` 与 `L73` JSDoc（移除 `?token=` 说明，补全终态原因）；`buildUrl()` 移除未使用参数 `sessionId` 及 `?token=`/`?sessionId=`，返回 `${proto}://${location.host}/api/ws/consult`。
    - 新增 `private authenticated = false`（在 `connect`/`handleClose`/`close` 均重置为 `false`）；`ws.onopen` 直接 `ws.send(JSON.stringify({ type: 'AUTH', token: getToken(this.kind), sessionId: this.room ?? undefined }))` 绕过门控；`send()` 与 `chatConfirmed()`（`L199`）同步校验 `this.authenticated`（未就绪时 `chatConfirmed()` 以 `new Error('连接尚未完成鉴权')` 拒绝）；收到 `READY` 帧时按序执行 `this.authenticated = true`、`this.retry = 0`、`this.onState('open')`、`this.startPing()`，再派发 `this.onFrame(parsed)`。
    - `handleClose` 将 `'unauthorized'`、`'forbidden'`、`'account disabled'`、`'unauthenticated'` 归为终态直接转 `failed` 停止退避，`'auth timeout'`、`'too many pending sessions'` 及其他非常规断开沿用既有 4 次指数退避。

**后端测试（6 个：1 Create，5 Modify；仅第 19 项触碰 `CODEOWNERS`）**

19. **`backend/src/test/java/com/yuzhua/contract/OpenApiContractTest.java` (Modify — `CODEOWNERS`)**
    - `WS_CLIENT_FRAMES` 新增 `"AuthFrame"`（仅增量追加断言）。
20. **`backend/src/test/java/com/yuzhua/config/AppPropertiesValidationTest.java` (Modify)**
    - 补全 `Security.allowedOrigins` 校验单测（空列表与空串绑定允许；含 `*` / 子串 `*` / 空白 / 非 `http(s)://` / 尾斜杠均被拒绝）。
21. **`backend/src/test/java/com/yuzhua/security/WsHandshakeInterceptorTest.java` (Modify — PIT Tier-1 `95.23%`，存活 `<= 1`)**
    - 校验无 `token` query 放行、含 `?token=...` 返回 `400` 拒绝升级，维持双条件变异棘轮不退化。
22. **`backend/src/test/java/com/yuzhua/websocket/ConsultWebSocketHandlerTest.java` (Modify — PIT Tier-1 `82.24%`，存活 `<= 19`)**
    - 更新 `setUp()` 夹具注入 `JwtUtils`、为所有 mock `WebSocketSession` 补 `when(wsSession.getId()).thenReturn(...)` 并提供统一 `afterConnectionEstablished + AUTH` 建连辅助方法；补全未鉴权不触碰 `registry`/医生上线、首帧 `AUTH` 激活与自动订阅、畸形 JSON / 非 `AUTH`（`unauthenticated`）、空/无效/停用 JWT（`unauthorized`）、管理员（`forbidden`）、重复 `AUTH` 报错、超时关闭（`auth timeout`，通过包级测试构造传短超时）、超 256 并发拒收、**阻塞 `accountGuard.active()` 期间并发 `afterConnectionClosed` 不登记僵尸连接与不标医生上线**、早断连清理与 `destroy()` 用例。
23. **`backend/src/test/java/com/yuzhua/it/ConsultWebSocketIT.java` (Modify)**
    - 显式携带 `Origin` 并在 `onopen` 发送首帧 `AUTH`，覆盖同源（含 `X-Forwarded-Proto: https`）、自定义白名单跨源、恶意 `Origin` 返 `403`、携带 `?token=` 返 `400`、不发 `AUTH` 触发 `1008/auth timeout` 关闭。
24. **`backend/src/test/java/com/yuzhua/it/CorsSecurityIT.java` (Create)**
    - 基于 `SpringBootTest.WebEnvironment.RANDOM_PORT` + JDK `HttpClient`（真实穿透 Tomcat `RemoteIpValve`），验证无 `Origin` 与 `Origin: https://yuzhua-petclinic.top` 配合 `X-Forwarded-Proto: https` 写接口放行、自定义白名单跨源放行、非白名单跨源 `OPTIONS` 与写接口返回 `403` 且响应无 `Access-Control-Allow-Credentials: true`。

**前端与网关单测（3 个：1 Create，2 Modify）**

25. **`frontend/tests/consult-socket.test.mjs` (Modify)**
    - 验证无 `?token=`、`onopen` 发 `AUTH`、`READY` 前 `send`/`chatConfirmed` 被拦截、`READY` 后才转 `open`/重置 `retry`/启动心跳、4 类终态停止重连、2 类瞬态继续退避。
26. **`frontend/tests/consult-send.test.mjs` (Modify)**
    - `openSocket()` 断言首帧 `ws.sent[0]` 为 `AUTH` 并清空 `ws.sent.length = 0`（防既有 `L178-193` `CHAT` 断言下标偏移），再派发 `READY`。
27. **`frontend/tests/nginx-headers.test.mjs` (Create)**
    - 静态校验 `deploy/nginx/snippets/security-headers.conf` 含全部 6 条带 `always` 的响应头（无 HSTS）；校验 `deploy/nginx/default.conf` 中 `server` 块与全部含 `add_header` 的 `location` 均 `include` 该片段，且包含 `$forwarded_proto` `map`、`set_real_ip_from`、`limit_conn_status 429`、`limit_req_status 429`、`token` `400` 前置拦截且无 `error_log /dev/null`。

**L3 WS 协议脚本与文档（7 个 Modify）**

28. **`tools/acceptance.mjs` (Modify)**、29. **`tools/audit_regression.mjs` (Modify)**、30. **`tools/business_rules_check.mjs` (Modify)**、31. **`tools/read_receipt_check.mjs` (Modify)**
    - 4 个脚本移除 `?token=` 握手，均显式绑定 `ws.onopen` 发送 `AUTH`（`audit_regression.mjs` 同步调用其内部用于唤醒异步帧等待队列的 `wake()` 辅助函数）；`audit_regression.mjs:127-143,296` 探针补合法 `Origin` 并更新为验证 `?token=` 握手返 `400` 及停用账号首帧 `AUTH` 返 `1008/unauthorized`。
32. **`AGENTS.md` (Modify)**：规矩五 `15 帧` → `16 帧`。
33. **`docs/接口文档.md` (Modify)**：更新 `L228`（`axios` → `fetch`）与 `L232–268`（移除 `?token=` 与 `L265` 握手自动进房旧描述，记录无 query 握手 + 首帧 `AUTH` 5 类上行帧契约与关闭语义）。
34. **`docs/部署步骤.md` (Modify)**：更新 `L197–202,351` 与 `7.3 节 L424–458`（补充 `YUZHUA_ALLOWED_ORIGINS`、移除 `?token=` 说明、补充宿主机外层 `X-Forwarded-Proto` 与 `X-Forwarded-For`/`X-Real-IP` 检查）。

---

### PR 3（Track B）：无障碍地标、5 个核心表单、高对比度、滚动条、轻量化浮层与 `/demo` 修正（46 个文件：2 Create，44 Modify）

- **前置依赖**：无（与 Track A 解耦，若 PR 1 已合入则在最新主干上合并）。
- **检查点**：前端 L0/L1/L2 全量（含 `npm run test:lcov-report`、TS diff 覆盖率 `>= 80%`、`bundle-budget.mjs <= 85 KB` gz、`node frontend/tests/payment-ticket.browser.mjs`）+ L3 `node tools/main_flow_browser.mjs --standalone` + `node tools/screenshots.mjs`。

#### PR 3 目标文件（46 个）

**基础 HTML、全局样式、核心工具与路由（8 个 Modify）**

1. **`frontend/index.html` (Modify — 门禁 `<= 14 KB` gz)**
   - `<head>` 新增 `<meta name="color-scheme" content="light">`；移除 `L25` `.boot-shell` 上的 `role="status"`、`aria-live="polite"` 与 `aria-label="页面加载中"`。
2. **`deploy/demo/index.html` (Modify — 受内部 `<style>` `L206–208, 283–290, 304` 选择器约束)**
   - 将 `L400–427` 前 3 张图的 `<figcaption>` 移入对应 `<figure>` 内部，同时把 `.shot` 横向滚动与 `.phone-shot` 的 `width: min(280px, 100%)` 下沉至 `<figure>` 内包裹图片的 `<div class="shot-media">`（维持内部 `<style>` 命中且不压窄图注）；移除 `L204` `scrollbar-width: thin`。
3. **`frontend/src/styles/main.css` (Modify)**
   - 保持既有单层 `@layer element-plus`（不加 `@layer element-plus, reset;`）与 `L500-502` 全局减动效不变；`html` 补 `color-scheme: light`、`scroll-padding-top: 72px`、`scroll-padding-bottom: 80px`。
   - `body.client-mode .el-input__wrapper:focus-within` 补充聚焦与 `:user-invalid` / `[aria-invalid="true"]` 描边规则；`L364/370` 按钮改 `height: auto; min-height: 44px` / `48px`；新增 `::selection { background: var(--color-primary-disabled); color: var(--color-ink); }`；`.sr-only` 改 `clip-path: inset(50%)` + `:where(:not(:focus-within, :active))` 并新增 `.skip-link`。
   - `L213-224` 改 `.pc-kv:not(:last-child)` 并**同步将 `L505` 改为 `body.client-mode .pc-kv:not(:last-child)`**（防止客户端末项 `.pc-kv` 出现 3px 粗底边）；删 `L242/549` 废弃 `-webkit-overflow-scrolling: touch`；`L515` `.el-dialog__body` 增 `overscroll-behavior: contain`；新增顶层 `@media (forced-colors: active)` 输入焦点环（`outline: 2px solid Highlight`）与底栏激活态边框指示。
4. **`frontend/src/styles/admin.css` (Modify)**
   - 保持 `L74-76` 全局减动效不变；`L31` `100vw` 改 `100dvw`；新增顶层 `@media (forced-colors: active)` 输入焦点 `outline` 兜底；补 `.pc-scroll-x:focus-visible` 焦点轮廓（不在非滚动元素 `.body` 上设无效 `scroll-padding-top`）。
5. **`frontend/src/styles/entry-el.css` (Modify)**
   - `L71` `transition: .1s` 与 `L266/288` `transition: all` 替换为精确属性（`color`、`background-color`、`border-color`）；`L231,439` 补 `.el-input__wrapper:focus-within` 与错误态规则；补 `.el-input__inner::-webkit-search-cancel-button { appearance: none; }`；`L431` 必填星号改双声明 `content: "*"; content: "*" / "";`；`L588-608` 适配固定 Flexbox 轻提示容器 `.pc-toast-host`（`position: fixed; inset: 20px 16px auto; z-index: 3000; display: flex; flex-direction: column; align-items: center; gap: 16px; pointer-events: none;`）与子项 `.pc-toast-host > .el-message`（`position: static; transform: none; pointer-events: auto;`）。
6. **`frontend/src/utils/toast.ts` (Modify — 首屏 20 文件，非 JSDoc 白名单，禁止写 `/** ... */`；diff 覆盖 `>= 80%`)**
   - 删除 `layoutToasts()` 与全部 `offsetHeight` 读取，改为懒建普通固定 Flexbox 容器 `.pc-toast-host`（复用前校验 `hostDoc === document && host.isConnected !== false` 适配跨用例 `document` stub）。
   - 按 `type` 设定无障碍角色：`error`/`warning` 用 `role="alert"`，`info`/`success` 用 `role="status"`；为每条 toast 保存 `timerId`，手动调用 `close()` 时执行 `clearTimeout(timerId)`。
7. **`frontend/src/utils/imageViewer.ts` (Modify — 非 JSDoc 白名单；diff 覆盖 `>= 80%`)**
   - 在 `openImageViewer()` 中加无 DOM 守卫（`typeof document !== 'undefined' && document.activeElement instanceof HTMLElement`）同步记录触发元素（兼容无 DOM 的 Node 测试 `consult-send.test.mjs:3,63,93`）；在 `closeImageViewer()` 末尾若记录元素仍满足 `el.isConnected` 则调用 `el.focus({ preventScroll: true })` 并清空引用。
8. **`frontend/src/router/index.ts` (Modify — 首屏 20 文件)**
   - 扩展 `RouteMeta` 新增 `title?: string`，补齐全部 38 条具名叶路由标题：

     | 路由 `name` | `meta.title` | 路由 `name` | `meta.title` |
     | --- | --- | --- | --- |
     | `login` | `用户登录` | `admin-dashboard` | `数据概览` |
     | `register` | `用户注册` | `admin-appointments` | `预约管理` |
     | `home` | `""`（使用 `BRAND.title`） | `admin-appointment` | `预约详情` |
     | `doctors` | `找医生` | `admin-schedule` | `排班管理` |
     | `doctor` | `医生详情` | `admin-my-schedule` | `我的排班` |
     | `book` | `预约挂号` | `admin-doctors` | `医生管理` |
     | `notices` | `医院公告` | `admin-departments` | `科室管理` |
     | `notice` | `公告详情` | `admin-users` | `用户管理` |
     | `order` | `预约详情` | `admin-pets` | `宠物管理` |
     | `consult` | `在线问诊` | `admin-records` | `病历管理` |
     | `consultNew` | `发起问诊` | `admin-record-detail` | `病历详情` |
     | `consultRoom` | `问诊会话` | `admin-workbench` | `接诊工作台` |
     | `record` | `病历详情` | `admin-reviews` | `评价管理` |
     | `review` | `就诊评价` | `admin-notices` | `公告管理` |
     | `my-orders` | `我的预约` | `admin-consult-records` | `问诊记录` |
     | `my-pets` | `我的宠物` | `admin-consult` | `问诊会话` |
     | `my-records` | `我的病历` | `admin-consult-room` | `问诊会话详情` |
     | `my-profile` | `个人资料` | `admin-profile` | `账号设置` |
     | `admin-login` | `工作台登录` | `not-found` | `页面未找到` |

   - `afterEach` 更新 ``document.title = title ? `${title} | ${BRAND.name}` : BRAND.title``；当 `!failure && from !== START_LOCATION && to.path !== from.path && !to.hash` 时于 `nextTick` 聚焦 `#main-content`（`focus({ preventScroll: true })`）。

**布局与公共组件（9 个 Modify）**

9. **`frontend/src/layouts/ClientLayout.vue` (Modify — 首屏 20 文件)**
   - 补 `.skip-link` 与 `#main-content tabindex="-1"`；给 `.brand b`（`L221-225`）补 `white-space: nowrap; overflow: hidden; text-overflow: ellipsis;` 保证 `.top` 稳定单行 `60px`。
   - 用户菜单触发按钮移除 `aria-haspopup="menu"` 与 `@click`，加 `:popovertarget="menuId"` 并保留 `:aria-expanded="menuOpen"`；保留既有 `<ul :id="menuId" ref="menuEl" class="me-menu" popover="auto" @toggle="onMenuToggle">` 与 `li.divided` 结构（移除 `v-if="menuOpen"`、`role="menu"`/`none`/`menuitem` 与全局 `document` 监听，`onMenuToggle` 按 `(e as ToggleEvent).newState === 'open'` 同步 `menuOpen`）；`.me-menu[popover]` 样式设 `inset: 60px max(var(--page-margin), calc((100% - var(--content-width)) / 2 + var(--page-margin))) auto auto; margin: 0;`（不覆写默认隐藏的 `display`），在点击菜单项、`logout`、`!store.logged` 与 `route.path` 变更时调用 `menuEl?.hidePopover()`。
   - `L131` 头像补 `width="26" height="26" decoding="async"`；30s 未读轮询监听 `document` `visibilitychange`，隐藏时暂停、切回前台且 `store.logged` 为真时立即补偿一次。
10. **`frontend/src/layouts/AdminLayout.vue` (Modify)**
    - 顶部补 `.skip-link`；`<aside class="side">` 内包裹 `<nav aria-label="后台导航">`；面包屑改为 `<nav class="crumb" aria-label="面包屑"><ol>`，将 `L306` 的 `display: flex; align-items: center; gap: 10px;` 下沉至 `.crumb ol`（重置 `margin`/`padding`/`list-style`），分隔符用 `<li aria-hidden="true">/</li>`、末项标 `aria-current="page"`；`L162` `<section class="body">` 改 `<main id="main-content" class="body" tabindex="-1">`；`L142-151` `<span class="me">` 改 `<button type="button" class="me">`（重置按钮原生样式并删 `L272` `outline: none`）；30s 未读轮询监听 `visibilitychange` 隐藏暂停、切回前台且 `store.logged && store.isDoctor` 时补偿一次。
11. **`frontend/src/components/LoginScene.vue` (Modify — 首屏 20 文件)**：既有 `<main>` 补 `id="main-content" tabindex="-1"`。
12. **`frontend/src/components/LoginForm.vue` (Modify — 首屏 20 文件，须保 `20-admin-login.png` `880×1510` ±2px)**
    - 保留既有 `novalidate`，删除 `<form @keydown.enter="onEnter">` 防止清空/显隐密码按钮按 `Enter` 误提交；删 JS `focused` 改由 `:focus-within` 驱动；在 `<input>` 仅用 `event.isComposing` 守卫（删 `keyCode === 229`）；补 `name`、`required`、`minlength="6"`、`enterkeyhint="next"|"done"`、`autocorrect="off"`、`autocapitalize="none"`、`spellcheck="false"`；清空与显隐密码按钮删 `tabindex="-1"`，显隐按钮补 `:aria-pressed="showPwd"`；内联错误节点命名 `login-username-error` / `login-password-error` 并绑定动态 `aria-invalid` / `aria-describedby`，校验失败聚焦首个错误输入项。
13. **`frontend/src/components/ChangePasswordForm.vue` (Modify)**
    - 将 `autocomplete` prop 默认值由 `false` 改为 `true`；提交按钮移入 `<el-form @submit.prevent="savePw">` 内设 `native-type="submit" size="default"`（防止受外层 `size="small"` 缩小）并**删除原 `@click="savePw"`**；`savePw` 入口在 `await validate()` 前增加 `if (busy.value) return` 防回车重入；在 3 个 `<el-input>` 绑定 `@keydown.enter` 拦截 `event.isComposing`；补 `name`、`autocomplete="current-password"|"new-password"`。
14. **`frontend/src/components/DoctorCard.vue` (Modify — 首屏 20 文件)**：`L37` 头像补 `width="52" height="52" decoding="async"`。
15. **`frontend/src/components/ImageUpload.vue` (Modify)**：`L63` `<el-image loading="lazy">` 外包零边距无边框 `<button type="button" class="thumb-btn">` 保持 `84×84px`；`L91-95` `.del` 在 `@media (pointer: coarse)` 下用伪元素扩至 `44×44px`。
16. **`frontend/src/components/ConsultPanel.vue` (Modify)**：删除 `L186` `event.keyCode === 229` 并**同步更新 `L185` `// 原因:` 注释**；`L351-356` 滚动条 thumb 改 `var(--color-muted)`（`>= 3:1` 对比度）、高对比态 `var(--color-ink)`、删除 hover `scrollbar-color` 切换、将 `::-webkit-scrollbar` 移入 `@supports not (scrollbar-color: auto)`。
17. **`frontend/src/components/MedicalRecordSheet.vue` (Modify)**：`L57/94` 命名 `container-name: record-sheet`。

**前后台视图（24 个 Modify — 全部采用完整仓库相对路径）**

| 编号与文件相对路径 | 具体改动 |
| --- | --- |
| 18. `frontend/src/views/NotFound.vue` (Modify) | `<main>` 补 `id="main-content" tabindex="-1"` |
| 19. `frontend/src/views/client/Home.vue` (Modify) | 搜索栏改 `<search><form @submit.prevent="search">` + `<input type="search" name="q" enterkeyhint="search" autocorrect="off" spellcheck="false">` + `<button type="submit">`；删 `searchFocused`、清空按钮 `tabindex="-1"`、原 `@click="search"` 与 `@keyup.enter="search"` |
| 20. `frontend/src/views/client/Register.vue` (Modify) | `<main>` 补 `id="main-content" tabindex="-1"`；`<el-form @submit.prevent="submit">` + `native-type="submit"`，删原 `@keyup.enter` 与 `@click="submit"`；`submit` 入口在 `await validate()` 前加 `if (busy.value) return` 防重入；补 `autocomplete`（`username`/`nickname`/`tel`/`new-password`）、`type="tel"`、`inputmode="tel"`、`autocorrect="off"`、`autocapitalize="none"` |
| 21. `frontend/src/views/client/Booking.vue` (Modify) | 删除 `L439` 废弃 `-webkit-overflow-scrolling: touch` |
| 22. `frontend/src/views/client/MyPets.vue` (Modify) | `L132` 改 ``:aria-label="`编辑档案：${p.name}`"``，`L131` 统一 ``:aria-label="`删除：${p.name}`"`` |
| 23. `frontend/src/views/client/MyProfile.vue` (Modify) | `L71/98` `<h3>` 改 `<h2>`（同步 `L106` CSS）；提交按钮移入 `<el-form @submit.prevent="save">` 设 `native-type="submit" size="default"` 并删原 `@click="save"`；`save` 在 `await validate()` 前加 `if (saving.value) return` 防重入；补 `autocomplete`（`nickname`/`tel`/`email`/`address-level2`/`street-address`）、`type="tel"|"email"`、`inputmode="tel"|"email"` |
| 24. `frontend/src/views/client/RecordDetail.vue` (Modify) | 无 `row` 态补 `<h1 v-if="!row" class="sr-only">电子病历</h1>` |
| 25. `frontend/src/views/client/NoticeDetail.vue` (Modify) | 无 `row` 态补 `<h1 v-if="!row" class="sr-only">医院公告</h1>`；`L58-59` 可点击封面包 `<button type="button">` 并设 `display: block; width: 100%; padding: 0; border: 0; background: none;`；`L85` `.cover` 设 `aspect-ratio: 16 / 9` |
| 26. `frontend/src/views/client/NoticeList.vue` (Modify) | `L100` `<el-image>` 补原生 `loading="lazy"` |
| 27. `frontend/src/views/admin/RecordDetail.vue` (Modify) | 无 `row` 态补 `<h1 v-if="!row" class="sr-only">电子病历</h1>` |
| 28. `frontend/src/views/admin/MySchedule.vue` (Modify) | `L134/158/164` 命名 `container-name: schedule-list`；仅删除与 `@container` 重复的 `L168-174`（`@media (max-width: 1100px)`），保留 `L175-183`（`@media (max-width: 600px)`）维持 `35-doctor-my-schedule.png` 基线 |
| 29. `frontend/src/views/admin/AppointmentDetail.vue` (Modify) | 跳级 `<h3>`/`<h4>` 改 `<h2>` 并同步更新 `<style scoped>` `L188,196` 选择器 |
| 30. `frontend/src/views/admin/ConsultRoom.vue` (Modify) | 跳级 `<h3>`/`<h4>` 改 `<h2>` 并同步更新 `<style scoped>` `L171,175` 选择器 |
| 31. `frontend/src/views/admin/Profile.vue` (Modify) | `L34` 页顶补与 `AdminLayout.vue:163` 一致的 `<div class="admin-page-heading"><h1>账号设置</h1></div>`；`L74` `<h3>` 改 `<h2>` 并同步更新 `<style scoped>` `L94` `h3` 选择器为 `h2` |
| 32. `frontend/src/views/admin/Appointments.vue` (Modify) | `.admin-list-summary` 补 `id="admin-appointments-summary"`，`.pc-scroll-x` 补 `tabindex="0" role="region" aria-labelledby="admin-appointments-summary"`；`L361,403,407` 补 `container-name: appt-card` |
| 33. `frontend/src/views/admin/ConsultList.vue` (Modify) | `.pc-scroll-x` 补 `tabindex="0" role="region" aria-label="问诊会话列表"` |
| 34. `frontend/src/views/admin/ConsultRecords.vue` (Modify) | `L276-277` 可点击 `<el-image>` 包零边距无边框 `<button type="button" aria-label="放大查看图片">` 并补 `alt=""`；`.admin-list-summary` 补 `id="admin-consult-records-summary"` 绑定 `.pc-scroll-x` |
| 35. `frontend/src/views/admin/Schedules.vue` (Modify) | 弹窗内 `L320,347` `<h3>` 改 `<h2>`（`.form-section` 无需改 CSS）；`.admin-list-summary` 补 `id="admin-schedules-summary"` 绑定 `.pc-scroll-x` |
| 36. `frontend/src/views/admin/Records.vue` (Modify) | `.admin-list-summary` 补 `id="admin-records-summary"` 绑定 `.pc-scroll-x` |
| 37. `frontend/src/views/admin/Departments.vue` (Modify) | `.admin-list-summary` 补 `id="admin-departments-summary"` 绑定 `.pc-scroll-x` |
| 38. `frontend/src/views/admin/Doctors.vue` (Modify) | `.admin-list-summary` 补 `id="admin-doctors-summary"` 绑定 `.pc-scroll-x`（不改动列宽与 `tableDensity.ts`） |
| 39. `frontend/src/views/admin/Notices.vue` (Modify) | `.admin-list-summary` 补 `id="admin-notices-summary"` 绑定 `.pc-scroll-x` |
| 40. `frontend/src/views/admin/Pets.vue` (Modify) | `.admin-list-summary` 补 `id="admin-pets-summary"` 绑定 `.pc-scroll-x` |
| 41. `frontend/src/views/admin/Users.vue` (Modify) | 跳级 `<h3>` 改 `<h2>` 并同步 `<style scoped>` `L209` 选择器；`.admin-list-summary` 补 `id="admin-users-summary"` 绑定 `.pc-scroll-x` |

**PR 3 单测、浏览器回归与文档（5 个：2 Create，3 Modify）**

42. **`frontend/tests/http.test.mjs` (Modify)**：`L189` 与 `L270` `document.createElement` mock 桩将 `appendChild: (child) => { toastText = child.textContent }` 调整为 `if (child.textContent) toastText = child.textContent`，防止 `host.appendChild(el)` 覆写子文本断言（不修改 `http.ts` 或超时断言）。
43. **`frontend/tests/toast.test.mjs` (Create)**：覆盖 Flexbox 容器懒建与 `document` 切换重建、`error`/`warning` 用 `role="alert"` vs `info`/`success` 用 `role="status"`、以及手动 `close()` 清理 `timerId`。
44. **`frontend/tests/image-viewer.test.mjs` (Create)**：满足 `check-diff-coverage.mjs:161` `>= 80%` 门禁，覆盖打开记录 `activeElement`、关闭归还焦点、触发节点已脱树不抛错及无 DOM（`document === undefined`）兜底。
45. **`tools/main_flow_browser.mjs` (Modify)**：补充客户端用户菜单 Popover 打开/关窗与图片灯箱关闭后焦点归还触发元素的自动化浏览器断言。
46. **`AGENTS.md` (Modify)**：规矩四补充 Baseline 2025（含 iOS Safari 18.3+）基线声明（不改 `L53` `AbortController` 描述）。

---

### PR 4（Track B）：全量 URL 导航语义化与 4 套脚本同步（28 个文件：全部 Modify，零 `CODEOWNERS` 文件）

- **前置依赖**：PR 3 已合入。
- **原子同提交边界**：按钮链接字色修复 + 全部 22 个视图/组件语义链接替换 + 4 套浏览器/截图/视频脚本选择器同步须在同一 PR 内合入，避免过渡期选择器失配导致截图或 E2E 失败。
- **检查点**：前端 L1/L2 全量 + L3 `node tools/main_flow_browser.mjs --standalone` + `node tools/skeleton_check.mjs` + 全量 32 张 `node tools/screenshots.mjs`。

#### PR 4 目标文件（28 个 Modify）

**样式前置修复（2 个 Modify）**

1. **`frontend/src/styles/main.css` (Modify)**
   - 在未分层区拆分两条规则覆盖 `a { color: inherit; }`：
     - `a.el-button:not(.is-link) { color: var(--el-button-text-color); text-decoration: none; }` 及其 `:hover`/`:focus-visible`（`var(--el-button-hover-text-color)`）与 `:active`（`var(--el-button-active-text-color)`）；
     - `a.el-button.is-link { color: var(--el-button-text-color); text-decoration: none; }` 及其 `:hover`/`:focus-visible`（`var(--el-button-hover-link-text-color)`）与 `:active`（`var(--el-button-active-color)`），防止后台主色链接按钮悬停变透明底白字。
2. **`frontend/src/styles/entry-el.css` (Modify)**
   - 仅修正 `L122-126` 既有 `.el-button.is-link:hover` 将 `var(--el-button-hover-text-color)` 改为 `var(--el-button-hover-link-text-color)`；**不向首屏 `entry-el.css` 复制任何非首屏按钮变体**。

**全量导航语义化视图与组件（22 个 Modify — 全部使用完整仓库相对路径）**

| 编号与文件相对路径 | 改造项与防回归细节 |
| --- | --- |
| 3. `frontend/src/layouts/ClientLayout.vue` (Modify) | 顶栏「登录」、用户菜单 3 项（同步 `.me-menu button` → `.me-menu :is(a, button)`）、底栏 4 Tab 改 `<router-link>`（保留 `.tab` 盒模型与 `:aria-current`） |
| 4. `frontend/src/components/DoctorCard.vue` (Modify) | `L76`「查看医生」改 `<router-link @click.stop>`（保留 `.stop` 防冒泡触发父级 `<article @click="open">`） |
| 5. `frontend/src/components/ConsultPanel.vue` (Modify) | `L248` 到院建议「去预约挂号」改 `<router-link custom v-slot="{ href, navigate }"><el-button tag="a" :href="href" @click="navigate">` |
| 6. `frontend/src/views/NotFound.vue` (Modify) | `L11` 返回首页改 `<router-link custom v-slot><el-button tag="a">` |
| 7. `frontend/src/views/client/Home.vue` (Modify) | `L130` 科室网格 `button.dept` 改 `<router-link class="dept">` |
| 8. `frontend/src/views/client/DoctorDetail.vue` (Modify) | `L299-300`「图文问诊 免费」与「立即挂号」改 `<router-link :to="..." custom v-slot="{ href, navigate }"><el-button tag="a" :href="href" @click="onCtaClick($event, navigate)">`，保留未登录 `ElMessage.info` + `redirect` 提示与由 `nextSlot` 计算的 `:to`（`L243` 含 `disabled` 态号源时段保持 `<button>`） |
| 9. `frontend/src/views/client/Booking.vue` (Modify) | `L344` 跳转入口改 `<router-link custom v-slot><el-button tag="a">`（`L266` `router.back()` 保持 `<button>`） |
| 10. `frontend/src/views/client/ConsultList.vue` (Modify) | `L48`「发起问诊」改 `<router-link custom v-slot><el-button tag="a">` |
| 11. `frontend/src/views/client/ConsultRoom.vue` (Modify) | `L80` 返回列表（固定 `/consult`）与 `L102` 改 `<router-link custom v-slot><el-button tag="a">` |
| 12. `frontend/src/views/client/MyOrders.vue` (Modify) | `L171,176-178,186` 改 `<router-link custom v-slot><el-button tag="a">` |
| 13. `frontend/src/views/client/OrderDetail.vue` (Modify) | `L32,198,204,400` `notice.action` 拆为 `{ kind: 'link'; to; label } \| { kind: 'action'; onClick; label }` 可辨识联合类型；其余纯 URL 跳转（`L230-253,413,458,463-470`）改 `<router-link custom v-slot><el-button tag="a">`（纯文本链接用 `<router-link>`），`L659` `.rec-link` 补 `display: inline-block` 维持高度 |
| 14. `frontend/src/views/client/MyRecords.vue` (Modify) | 移除 `L57` 外层不可聚焦 `<div @click="router.push(...)">`，改为标题 `<router-link>` 与 `L67,72` 操作区 `<router-link custom v-slot><el-button tag="a">`，同步标题链接样式 |
| 15. `frontend/src/views/client/RecordDetail.vue` (Modify) | `L59,63,64` 改 `<router-link custom v-slot><el-button tag="a">` |
| 16. `frontend/src/views/client/NoticeDetail.vue` (Modify) | `L65-66` 改 `<router-link custom v-slot><el-button tag="a">` |
| 17. `frontend/src/views/admin/Dashboard.vue` (Modify) | `L230/234/251` 3 张 `.kpi` 卡片改 `<router-link>` 并同步 `L344-345` `button.kpi` → `a.kpi`；`L245/266/267/287` 改 `<router-link custom v-slot><el-button tag="a">`（须保 `21-admin-dashboard.png` `1440×1149` ±2px） |
| 18. `frontend/src/views/admin/Appointments.vue` (Modify) | `L284,287,291,336` 改 `<router-link custom v-slot><el-button tag="a">` |
| 19. `frontend/src/views/admin/AppointmentDetail.vue` (Modify) | `L69,144-145,153` 改 `<router-link custom v-slot><el-button tag="a">` |
| 20. `frontend/src/views/admin/ConsultList.vue` (Modify) | `L117-119` 拍平非法 `<router-link><el-button>` 嵌套为 `<router-link custom v-slot><el-button tag="a">` |
| 21. `frontend/src/views/admin/ConsultRoom.vue` (Modify) | `L91`（固定 `/admin/consult`）与 `L117` 改 `<router-link custom v-slot><el-button tag="a">` |
| 22. `frontend/src/views/admin/Records.vue` (Modify) | `L107` 改 `<router-link custom v-slot><el-button tag="a">` |
| 23. `frontend/src/views/admin/RecordDetail.vue` (Modify) | `L34` 改 `<router-link custom v-slot><el-button tag="a">` |
| 24. `frontend/src/views/admin/Workbench.vue` (Modify) | `L291` 改 `<router-link custom v-slot><el-button tag="a">` |

**回归、截图与视频脚本同步（4 个 Modify — 均不在 `CODEOWNERS`）**

25. **`tools/skeleton_check.mjs` (Modify)**：`L164,182,204,256,734,873` 对应 `button` 选择器更新为 `a` / `link`。
26. **`tools/main_flow_browser.mjs` (Modify)**：`L157` 对应选择器更新为 `a` / `link`。
27. **`tools/screenshots.manifest.json` (Modify)**：`L373,673,709,790` 对应选择器更新为 `a` / `link`。
28. **`tools/demo-video/storyboard.json` (Modify)**：`L211,287,350` 对应选择器更新为 `a` / `link`。（`frontend/tests/payment-ticket.browser.mjs` 维持零改动。）

---

### Verification Plan

按 [AGENTS.md](../../AGENTS.md) 规矩三五级分层验证执行（PR 周期执行 `L0`–`L3`，`L4` 由 `.github/workflows/scheduled-quality.yml` 周期执行；各 PR 跑齐所属子系统命令）：

- **派生契约重生成与 L0 本地秒级反馈（免 Docker）**:
  - 派生契约（PR 2）：`cd backend && mvn test -Dtest=OpenApiContractTest -Dopenapi.update=true && cd ../frontend && npm run api:gen`（核对 LF 换行）。
  - 后端 L0：`cd backend && mvn test -DexcludedGroups=meta`。
  - 前端 L0：`cd frontend && npm run test:fast`。
- **L1 本地轻量局部验证（免 Docker）**:
  - 后端 L1：`cd backend && mvn test`（含 Checkstyle、ErrorProne/NullAway、`ArchitectureRulesTest` 10 规则、`CommentGuardrailsTest`、`OpenApiContractTest` 与全量单测）。
  - 前端 L1：`cd frontend && npm run api:check && npm run typecheck && npm run lint && npm run style-guard && npm run deadcode && npm run test:coverage`（校验零 `@ts-expect-error`、零 `any`、首屏 20 文件零 EP、`style-guard` 与 `tableDensity.ts` `>= 95%`）。
  - 跨时区单测（PR 1）：`cd frontend && TZ=UTC node --test tests/business-rules.test.mjs tests/schedule-time.test.mjs`。
  - 编排校验：`docker compose config -q`。
- **L2 合并前全量门禁（需 Docker，完整命令以 [AGENTS.md](../../AGENTS.md) 规矩三 L2 命令块为准）**:
  - 后端全量：`cd backend && mvn --batch-mode --no-transfer-progress verify`（含 `ConsultWebSocketIT`、`CorsSecurityIT` 全量 `*IT`）。
  - 前端全量与 LCOV 导出：`cd frontend && npm run verify && npm run test:lcov-report`（`npm run verify` 校验生产构建与 `bundle-budget.mjs`：`index.html <= 14 KB` gz、入口 `<= 85 KB` gz、单图 `<= 50 KB`；`test:lcov-report` 产出 `frontend/coverage/lcov.info`）。
  - 增量覆盖、变异棘轮与查重：运行 `check-diff-coverage.mjs`（Java 与 TS 均 `>= 80%`）、`run-incremental-mutation.mjs`（双条件门禁 `scorePct >= floor (70%) && (scorePct >= baseline || survived <= baselineSurvived)`，覆盖本次实际改动的 3 个 Tier-1 模块：`paymentDeadline.ts` `76.11%` 存活 `<= 16`、`WsHandshakeInterceptor` `95.23%` 存活 `<= 1`、`ConsultWebSocketHandler` `82.24%` 存活 `<= 19`）、`collect-test-metrics.mjs`、`comment-audit-baseline.mjs --strict`、`npx --yes jscpd` 与 `.github/scripts` 门禁测试。
  - PR 浏览器回归：`node frontend/tests/payment-ticket.browser.mjs`（32 场景全过，含 `320×568` 与 `reducedMotion: 'reduce'`）。
- **L3 隔离栈专项回归与视觉/安全核验**:
  - 全栈镜像构建与响应头自检（PR 2，前置启动 `docker compose up -d --build --wait`，镜像构建内含 `RUN nginx -t`）：提取 `/` HTML 中的实际 `/assets/index-*.js` 路径，用 `curl -I` 核验 `/`、实际 `/assets/index-*.js`、`/demo/`、`/demo/agent-assets/`、`/demo-preload.json` 均携带 6 项基础安全头且 `gzip` 与 `Cache-Control` 符合 `deploy.yml` 冒烟条件，核验 `/api/ws/consult?token=x` 直返 `400` 且 `/api/swagger-ui/index.html` 正常可用；验证带 `Origin: https://yuzhua-petclinic.top` 与 `X-Forwarded-Proto: https` 的写接口与 WS 握手行为。
  - 隔离栈 E2E、骨架与 WS 协议脚本回归：
    - 独立自起栈：`node tools/main_flow_browser.mjs --standalone`（含 PR 3 新增的用户菜单 Popover 关窗与灯箱焦点归还断言）；
    - 依赖已启动隔离 QA 栈（`python tools/qa_env.py` 或 `docker compose up -d --build --wait`）：`node tools/skeleton_check.mjs`、`node tools/acceptance.mjs`、`node tools/audit_regression.mjs`、`node tools/business_rules_check.mjs`、`node tools/read_receipt_check.mjs`。
  - 全量 32 张截图回归（PR 3 / PR 4，默认连 `qa_env.py` `5197` 端口，验证容器 Nginx 响应头时加 `--base http://127.0.0.1:8088`）：`node tools/screenshots.mjs` 核验 **5 张 `full`**（`20-admin-login.png` `880×1510`、`21-admin-dashboard.png` `1440×1149`、`23-admin-schedule.png`、`41-admin-schedule-stopped-slot.png`、`42-admin-schedule-adjust-frozen.png` `1440×1901`，宽高误差均 `<= 2px`）、**10 张 `table`**（`22/24/25/26/27/28/29/30/33/35`，含 `35-doctor-my-schedule.png` `1136×652`，高误差 `<= 2px` 且宽误差 `<= max(2px, 5%)`）与 **17 张 `viewport`**（`01–14`、`31`、`32`、`36`，宽高误差均 `<= 2px`），且零 `pageerror`/`console.error`。
  - 无障碍手工核验（PR 3 / PR 4）：Windows 高对比度模式与纯键盘走查 CUJ 2。
  - 生产上线前检查（PR 2）：在宿主机执行只读 `nginx -T` 完成 [Question 1](#question-1-宿主机外层反代-nginx-配置核查与响应头去重归属部署-pr-2-前运维检查项)。

--------------------------------------------------------------------------------

<!-- Provenance: Indicates initial structural drafting via EGM. -->

*Drafted with EGM*
