# Code Scanning 告警排查交接（2026-12-09）

> 与 `docs/交接-20261209.md` 的关系：那份记录上午的 Actions 事件策略解阻与 PR 合并，其中「PR #57/#58 未合并」「6 个改动未提交」等状态现已过时（#57/#58/#62/#63 已陆续合入 `main`，静态门禁三件套随 PR #63 落地）。本文是下午的 **Code Scanning 专项交接**，只覆盖安全告警，两份并存、不要互相覆盖。
>
> 本文时间除特别说明外均为 **UTC**（北京时间 = UTC+8）。当前 `main` 为 `c92cc618`。

## 一、背景与目标

用户在 https://github.com/chake111/yuzhua-pet-clinic/security/code-scanning 看到大量告警，需要判断：是什么、是否影响当前 CI、是否过期、怎么修。后续按「列修复版本 → 重扫验证 → 细查 backend → 交接」推进。

**一句话结论**：页面上的 400+ 条不是同一类问题，也不是当前 PR 全挂；核心是 12-06 周度 L4 镜像扫描遗留的一大批告警，其中 **8 个 CRITICAL 真实存在且今天重扫仍未消失**。

## 二、结论速览

| 项 | 结果 |
| --- | --- |
| 告警总数 / open / fixed | **438 / 436 / 2**（重扫前为 403 / 401 / 2） |
| CRITICAL | **8 个，全部在 web 镜像；backend 0 个** |
| `security.yml`（push + PR） | 今天多次运行全绿；最新分析 = CodeQL 15 + Trivy FS 5 + Java 0 |
| 12-06 L4 定时 run `47642950628` | **失败**，失败点是 web 镜像 CRITICAL 阻断步骤 |
| 12-09 手动重扫 run `48266965998` | e2e 作业已失败；8 个 CRITICAL 未减少；backend 新增 35 条 |
| 源码改动 | **无**；未提交、未建 PR |

注意：镜像扫描只在 `scheduled-quality.yml` 的 `schedule` / `workflow_dispatch` 跑，**不是 PR 必需检查**；CodeQL 与 Trivy FS 才随每次 push/PR 运行。因此这批告警不阻塞 PR 合并。

## 三、告警全景（按 category）

| category | open | 严重级别分布 | 首次出现 | 来源工作流 |
| --- | ---: | --- | --- | --- |
| `trivy-image-web` | 331 | 8 critical / 91 high / 121 medium / 109 low / 2 none | 12-06 | `scheduled-quality.yml:e2e-and-image-scan` |
| `trivy-image-backend` | 85 | 0 critical / 4 high / 75 medium / 6 none | 12-06(50) + 12-09(35) | 同上 |
| `/language:javascript-typescript` | 15 | 14 high / 1 medium | 11-30 / 12-01 | `security.yml:codeql` |
| `trivy-fs` | 5 | 2 high / 1 medium / 2 low | 11-30 / 12-09 | `security.yml:trivy-fs` |

按工具：Trivy 421 条、CodeQL 15 条。按创建日期：12-06 381 条、12-09 36 条、11-30 18 条、12-01 1 条。

2 条 fixed：`#20`（CodeQL `js/unvalidated-dynamic-method-call`，12-01 修复）、`#3`（`DS-0026` backend/Dockerfile，12-09 07:25 自动 fixed；同规则随后从 PR 运行以新指纹重开为 `#403`）。

### 3.1 为什么页面数字这么大、且不会自动消失

1. 381 条来自 12-06 那一次镜像扫描。GitHub 按 **category + fingerprint** 管理告警，只有同一 category 再次上传 SARIF 且结果消失才会自动标 fixed。12-06 之后直到 12-09 手动重扫前，没有新的 `trivy-image-*` 分析，所以它们一直 open。
2. 12-09 重扫证明不是过期数据：web 仍是 **331 条、8 CRITICAL**，与 12-06 逐条一致；backend 由 50 涨到 85。
3. 同一规则在新 commit 复现时，只刷新 `most_recent_instance`（如 `#370` 的实例 commit 已变成 `c92cc618`），`created_at` / `updated_at` 仍保持 12-06，容易误判为「旧数据」。

### 3.2 backend 从 50 → 85 的性质

新增 35 条 = 4 high + 25 medium + 6 未定级，**全部是基础镜像的 OS 包 / Go stdlib**，不是业务代码引入：

- 4 high：`CVE-2026-136270` 命中 `locales` / `libc6` / `libc-gconv-modules-extra` / `libc-bin`，`2.43-2ubuntu2.7 → 2.43-2ubuntu2.8`。
- 20 medium：5 个 glibc CVE × 同上 4 个包，修复同为 `.8`。
- 其余：`passwd` / `login.defs`（`CVE-2026-135901`）、`libexpat1`（`CVE-2026-141595/141596`）、`libzstd1`（`CVE-2026-124851`）、`/usr/bin/pebble` 的 Go `stdlib` v1.27.3（6 条未定级，修 1.27.5）。
- 12-06 遗留 50 条全为 medium，集中在 `openssl` / `openssl-provider-legacy` / `libssl3t64`（各 9 条）、`perl-base`（5 条），以及两组各 8 条的 util-linux 系列。

**「backend 那 8 个」的两种口径**：backend 没有 8 个 CRITICAL；页面里重复 8 次的是两个 medium CVE —— `CVE-2026-78408` 与 `CVE-2026-76642`，各命中 `util-linux` / `mount` / `login` / `libuuid1` / `libsmartcols1` / `libmount1` / `libblkid1` / `bsdutils`，修复 `2.41.3-3ubuntu2.2 → 2.41.3-3ubuntu2.4`。

## 四、时间线

| 时间 (UTC) | 事件 |
| --- | --- |
| 11-30 12:01 | Trivy FS 首次上传 5 条；12:44 CodeQL 上传 15 条（含 `#20`，后 fixed） |
| 12-01 07:27 | CodeQL `#21`（`consultSocket.ts:67`）新增，`#20` 标 fixed |
| 12-06 10:41 | L4 定时 run `47639793787`（`security.yml` 部分）正常 |
| 12-06 11:16 | L4 定时 run `47642950628` 启动（schedule） |
| 12-06 11:21 | 镜像 SARIF 上传：web 331 / backend 50；11:21:50「阻断前端镜像有补丁 CRITICAL 漏洞」`exit 1`，`e2e-and-image-scan` 5m07s 失败；`frontend-heavy` 被取消，`report-and-verdict` 失败 |
| 12-09 07:17 | `#403` 新增（backend/Dockerfile `DS-0026`，low）；07:25 旧 `#3` 自动 fixed |
| 12-09 09:04 | 经用户确认，触发 `gh workflow run scheduled-quality.yml --ref main` → run `48266965998` |
| 12-09 09:09 | 新 SARIF 上传：分析 `2352976793`（web 331，不变）、`2352975998`（backend 85，+35）；`e2e-and-image-scan` 09:09:57 failure，`backend-heavy` 09:10:22 success |
| 12-09 09:30 | `frontend-heavy`（Stryker）仍在跑，完整 run `in_progress`；最终 `report-and-verdict` 必失败，因 e2e 已失败 |

## 五、8 个 CRITICAL 明细与修复版本

全部来自 `yuzhua-web:local` 的 `nginx:1.28-alpine` 基础层，均为「有补丁」漏洞，所以被 L4 阻断。

| 告警 | CVE | 包 | 当前 → 修复 | 问题 |
| ---: | --- | --- | --- | --- |
| #366 | `CVE-2026-113425` | nginx | `1.28.3-r1 → 1.28.3-r8` | mail proxy worker UAF |
| #367 | `CVE-2026-121810` | nginx | `1.28.3-r1 → 1.28.3-r8` | HTTP/3 worker UAF |
| #368 | `CVE-2026-123007` | nginx | `1.28.3-r1 → 1.28.3-r8` | HTTP/2 流控窗口溢出 |
| #369 | `CVE-2026-123633` | nginx | `1.28.3-r1 → 1.28.3-r8` | HTTP/2 worker UAF |
| #370 | `CVE-2026-97205` | nginx | `1.28.3-r1 → 1.28.3-r8` | `ngx_http_core_module` UAF |
| #72 | `CVE-2026-111497` | brotli-libs | `1.2.0-r0 → 1.2.1-r0` | Brotli decoder 越界写 |
| #143 | `CVE-2026-31789` | libcrypto3 | `3.5.5-r0 → 3.5.6-r0` | OpenSSL 32 位堆溢出 |
| #288 | `CVE-2026-31789` | libssl3 | `3.5.5-r0 → 3.5.6-r0` | 同上（同 CVE 命中两个包） |

8 条告警对应 7 个 CVE。**本次修复是 Alpine 包 revision `r1 → r8` 及配套库升级，不是 nginx upstream 版本号变化**；只把 tag 改成 `1.28.3-alpine` 不等于修好，必须重扫验证。

## 六、已执行操作（留痕）

- 本机直跑 Trivy 失败，已放弃并清理临时文件：`trivy` 未安装；Docker daemon 未启动（`npipe:////./pipe/dockerDesktopLinuxEngine` 不存在）；下载 `trivy_0.70.0_windows-64bit.zip` 两次超时（180s 仅 3.9 MB / 48.9 MB，API 下载 300s 超时）。
- 改用 GitHub Actions 重扫，需用户确认后执行（触发外部 CI 属于外部状态变更）。
- 本地 `gh run watch 48266965998` 已停止；**CI run 本身继续在 GitHub 上跑**。
- 未改动任何源码、未提交、未建 PR、未 dismiss 任何告警。

## 七、修复方案（建议，均未落地）

### 7.1 P0 — web 镜像，解 8 个 CRITICAL

`deploy/web/Dockerfile` 最终阶段当前为 `FROM nginx:1.28-alpine`。最小改法：

```diff
 FROM nginx:1.28-alpine
+RUN apk upgrade --no-cache
 COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
```

`apk upgrade` 会覆盖 nginx / brotli-libs / libssl3 / libcrypto3 到仓库当前版本。放在 `COPY` 前以利用层缓存。

更确定性做法：先用 Trivy 验证一个已修复的 digest，再固定：

```dockerfile
FROM nginx:1.28-alpine@sha256:<已验证的 digest>
```

验证命令（需 Docker Desktop + Trivy）：

```bash
docker compose build web
trivy image --severity CRITICAL --ignore-unfixed yuzhua-web:local
```

目标 `Total: 0 (CRITICAL: 0)`。

### 7.2 P1 — backend 镜像，清 85 条

`backend/Dockerfile` 运行阶段已有 `apt-get update && apt-get install -y --no-install-recommends curl`，可补 `upgrade`：

```dockerfile
RUN apt-get update \
 && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/*
```

或固定 `eclipse-temurin:25-jre@sha256:<digest>`。

**门禁提醒**：`check-gate-integrity.mjs` 会拒绝 diff 新增行含 `-DskipTests` / `-Dmaven.test.skip` / `-Dcheckstyle.skip` / `--no-verify`。改 Dockerfile 时保留原有带这些参数的 Maven 行原样，把新逻辑加在别处；可用 `analyzeIntegrityDiff({diffText})` 本地预检。`apt-get` 不受影响。

### 7.3 P2 — CodeQL 15 条

均不在生产业务主链路，属工具脚本 / 演示代码：

| 规则 | 条数 | 位置 |
| --- | ---: | --- |
| `js/bad-tag-filter` | 8 | `.github/scripts/comment-review-gate.mjs`(3)、`tools/comment-audit-baseline.mjs`(2)、`tools/demo-video/compose/generate-project.mjs`(1)、`p4-verify.mjs`(1) |
| `js/incomplete-multi-character-sanitization` | 5 | `generate-project.mjs`(3)、`p4-verify.mjs`(1)、`render-cover.mjs`(1) |
| `js/xss-through-dom` | 1 | `deploy/demo/index.html:463` |
| `js/xss-through-exception` | 1 | `tools/demo-video/record.mjs:377`（medium） |
| `js/unvalidated-dynamic-method-call` | 1 | `frontend/src/utils/consultSocket.ts:67` |

建议：确认是误报则带理由 dismiss；否则逐条修。`consultSocket.ts` 那条在生产代码里，优先级相对高。

### 7.4 P2 — Trivy FS 5 条

| 告警 | 规则 | 级别 | 位置 | 处理 |
| ---: | --- | --- | --- | --- |
| #4 | `DS-0002` | high | `deploy/web/Dockerfile` | 加非 root `USER` |
| #2 | `CVE-2026-93749` | high | `frontend/package-lock.json` | `source-map-js 1.2.1 → 1.2.2` |
| #1 | `CVE-2026-45249` | medium | `frontend/package-lock.json` | 升级对应依赖 |
| #5 | `DS-0026` | low | `deploy/web/Dockerfile` | 加 `HEALTHCHECK` |
| #403 | `DS-0026` | low | `backend/Dockerfile` | 加 `HEALTHCHECK` |

`compose.yaml` 里已给两个服务配了 healthcheck，但 Trivy 只扫 Dockerfile 本身，所以仍报 `DS-0026`。

## 八、遗留风险与待办

1. **run `48266965998` 未结束**：`frontend-heavy` Stryker 仍在跑（30 分钟 timeout），`report-and-verdict` 尚未开始；最终结果必为 failure（e2e 已 failure）。需要结论时再查一次 run。
2. **只改 Dockerfile 不会清页面**：必须重跑 L4（`workflow_dispatch`）上传同 category SARIF，331 条 web 告警才会自动关闭。
3. **浮动 tag 会再漂移**：`nginx:1.28-alpine` / `eclipse-temurin:25-jre` 都会随上游重建变化，建议 digest 固定 + 周期性刷新与扫描。
4. **总数是 438 不是 403**：重扫新增 35 条 backend 告警，任何基于旧数字的统计都要更新。
5. **本机环境阻塞**：Docker daemon 未运行、Trivy 未安装，无法本地验证镜像，只能依赖 CI。
6. `docs/交接-20261209.md` 第 3/4 节状态过时（PR 已合并、门禁已落地），需要时另行修订，不要直接照抄。
7. 协作约束：PR 用 `yuzhua-ai-bot` 创建；`enforce_admins=true` 下的合并、分支保护与 Actions 策略变更用 `chake111` 管理员令牌；提交信息遵循 Conventional Commits 且主题含中文，**不要用 `[skip ci]`**。

## 九、操作速查

```bash
# 告警全景（按 category / 严重级别）
gh api repos/chake111/yuzhua-pet-clinic/code-scanning/alerts --paginate \
  --jq '.[] | {number,state,rule:.rule.id,severity:.rule.security_severity_level,category:.most_recent_instance.category}'

# 单条告警详情与实例
gh api repos/chake111/yuzhua-pet-clinic/code-scanning/alerts/370
gh api repos/chake111/yuzhua-pet-clinic/code-scanning/alerts/370/instances --paginate

# 分析上传记录（确认同 category 是否刷新）
gh api repos/chake111/yuzhua-pet-clinic/code-scanning/analyses --paginate \
  --jq '.[] | {id,category,created_at,results_count}'

# 重扫镜像（会跑完整 L4，约 30 分钟，会触发外部状态）
gh workflow run scheduled-quality.yml --repo chake111/yuzhua-pet-clinic --ref main
gh run watch <RUN_ID> --repo chake111/yuzhua-pet-clinic --exit-status

# 本地验证（需 Docker Desktop + Trivy）
docker compose build web
trivy image --severity CRITICAL --ignore-unfixed yuzhua-web:local
```

## 十、证据链接

- 告警页：https://github.com/chake111/yuzhua-pet-clinic/security/code-scanning
- 12-06 失败 L4：https://github.com/chake111/yuzhua-pet-clinic/actions/runs/47642950628
- 12-09 重扫 L4：https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48266965998
- 本次分析记录：`2352976793`（web 331）、`2352975998`（backend 85）
- 8 个 CRITICAL：`#366` `#367` `#368` `#369` `#370` `#72` `#143` `#288`
- 今日新增低优先级：`#403`
- 相关文件：`.github/workflows/security.yml`、`.github/workflows/scheduled-quality.yml`、`.trivy.yaml`、`deploy/web/Dockerfile`、`backend/Dockerfile`、`compose.yaml`
