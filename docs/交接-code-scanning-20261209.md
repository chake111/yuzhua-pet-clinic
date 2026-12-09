# 2026-12-09 交接结论：Actions、部署与 Code Scanning

> 截至 2026-12-09 19:37（UTC+8）。本文是当前唯一交接结论，历史过程只保留必要索引。
> 统计必须区分“GitHub 当前开放告警”与“当前 main 已复扫确认”，两者不能混用。

## 一、当前状态速览

| 项目 | 当前结论 |
| --- | --- |
| main | `114ef95bd93349a797da98dbe5f5da387a45e3aa`，本地与 `origin/main` 一致，工作区干净 |
| 开放 PR | 0 |
| 当前最优先事项 | 生产已恢复；部署契约同源投递修复待合入并手动发版 |
| 最新 Deploy | run `48281007769`：`build-and-push` 成功，`deploy` 失败，线上冒烟未执行 |
| backend / frontend / security 检查 | 当前 main 对应检查成功，但不代表部署成功或镜像漏洞已消除 |
| 开放 Code Scanning 告警 | 418：web 331、backend 85、CodeQL 2 |
| 镜像告警对应的代码时点 | 仍是 #64 合并前的 `c92cc618`，不是当前 main `114ef95` |
| 最新完整 L4 | run `48266965998` 已结束并失败；8 个 web CRITICAL 阻断，后续作业连带失败或取消 |
| 本机验证限制 | Docker 守护进程不可用、Trivy 未安装；镜像验证依赖 CI |

**一句话结论：先恢复生产部署，再对最终修复提交重跑镜像扫描；不要把旧 SARIF 的 416 条镜像告警当成 #64 无效的实测证据。**

## 二、P0：main 生产部署失败

### 2.1 已确认事实

- 失败 run：https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48281007769
- 失败作业：`deploy`；失败步骤：`Deploy over SSH`。
- 两个 GHCR 镜像均成功构建、推送并拉取到服务器。
- backend 容器变为 healthy；web 容器启动后持续未通过健康检查。
- 最终错误：`container yuzhua-web-1 is unhealthy`。
- Deploy 在 Compose 等待阶段退出，后续线上 smoke test 没有执行。

这表示 **114ef95 发布失败**；仅凭该日志不能进一步断言整个站点已经不可用，需要查服务器容器和反向代理状态。

### 2.2 已确认根因（2026-12-09 22:40）

#64 同时把容器内 nginx 监听端口从 80 改为 8080、仓库 `compose.yaml` 改为 `127.0.0.1:8088:8080`、web healthcheck 改为 `http://127.0.0.1:8080/healthz`。但 `deploy.yml` 只投递镜像，从不投递 `compose.yaml`；服务器上的文件停留在 11-19 版本（`127.0.0.1:8088:80` 与无端口的 `healthz`）。

服务器只读取证确认：`docker ps` 显示 `yuzhua-web-1` 为 `127.0.0.1:8088->80/tcp (unhealthy)`；健康日志连续报 `wget: can't connect to remote host (127.0.0.1): Connection refused`（`FailingStreak=715`）；容器日志与构建日志显示 nginx 1.30 正常启动，构建期非 root 探活 `8080/healthz` 成功。因此是契约漂移，不是镜像问题。

### 2.3 已执行的恢复（可回退）

1. 备份服务器 `compose.yaml` 为 `compose.yaml.bak-20261209224033`，写入仓库当前版本（仅端口映射、healthcheck 与两个无影响的新增变量三处差异）。
2. `docker compose up -d --no-build --wait --wait-timeout 360`：db 未重建，backend/web 按新契约 recreate，三容器全部 healthy。
3. 复核：服务器 `curl http://127.0.0.1:8088/healthz` = 200，`/api/actuator/health` 为 UP；公网 `https://yuzhua-petclinic.top/healthz` = 200、`/` = 200、聚合健康为 UP；数据卷 `yuzhua_mysql_data` 保持原挂载。
4. 一次性把 `compose.yaml`、`sql`、`deploy/observability` 与新增的 `.deploy-staging/`、`.deploy-manifest.json` 交给 `deploy` 用户，供 CI 同源投递使用（见 `docs/部署步骤.md` 7.2）。

根因修复已随 PR #70 合并到 main `e1a1749`：投递清单 `deploy/deploy-bundle.json`、服务器同步脚本 `.github/scripts/deploy-sync.sh`、同 commit 检出与 sha256 校验、失败诊断与凭据清理、仓库内端口/挂载门禁。P0 关闭；因 PR 同时改动 `deploy/deploy-bundle.json`，push 自动触发 run `48329266399` 完成同源发版，三容器 healthy、公网冒烟全绿、manifest commit 与镜像 tag 一致。

## 三、Code Scanning：418 条的正确口径

### 3.1 当前开放告警清单

| category | open | 严重级别要点 | 最近分析提交 | 能否代表当前 main |
| --- | ---: | --- | --- | --- |
| `trivy-image-web` | 331 | 8 CRITICAL，其余为 high/medium/low/none | `c92cc618` | 否，需 post-#64 重扫 |
| `trivy-image-backend` | 85 | 0 CRITICAL | `c92cc618` | 否，需 post-#64 重扫 |
| `/language:javascript-typescript` | 2 | `#439`、`#6` | 当前 main 的 push 分析 | 是 |
| **合计** | **418** | 8 CRITICAL 全在 web 镜像 | 混合时点 | 不能称为“当前 main 实测 418 条” |

镜像分析证据：

- web：`2352976793`，2026-12-09 09:09 UTC，331 条，commit `c92cc618`。
- backend：`2352975998`，2026-12-09 09:09 UTC，85 条，commit `c92cc618`。
- 此后 #64/#65/#66 已合入，但尚未上传新的同 category 镜像 SARIF。

只有同 category 的新 SARIF 中结果消失，旧告警才会自动关闭。单独合并 Dockerfile 或依赖修复不会清理页面。

### 3.2 #64 的实际状态

已落地：

- web：`nginx:1.28-alpine` 最终阶段增加 `apk upgrade --no-cache`、非 root `USER nginx`、镜像 `HEALTHCHECK` 和构建期非 root 探活。
- backend：增加 `apt-get upgrade` 和镜像 `HEALTHCHECK`。
- compose 的 web 端口与 healthcheck 已适配容器内 8080。
- PR 阶段 Compose 构建、冒烟和 E2E 曾通过。

尚未确认：

- `apk upgrade` 是否消除了 web 的 8 个 CRITICAL；
- `apt-get upgrade` 是否减少了 backend 的 85 条；
- 当前生产配置能否正确运行非 root nginx，现已由部署失败暴露出配置链路问题。

因此应写成“**安全效果待 post-#64 镜像复扫**”，不能写成“已经修复”，也不能仅凭旧告警写成“已经证明无效”。

## 四、后续安全治理边界

### 4.1 web 镜像

旧分析中的 8 个 CRITICAL 为 nginx 5、libssl3/libcrypto3 2、brotli-libs 1。原有记录指出 nginx 包 revision 落后，但这仍需要基于 post-#64 镜像确认。

下一步应在最终镜像中记录：

- 镜像 digest；
- `nginx`、curl、OpenSSL、brotli 的实际包版本和仓库来源；
- `/etc/apk/world` 是否存在版本钉死；
- Trivy CRITICAL 扫描结果。

若确认 `nginx:1.28-alpine` 无法满足修复版本，再评估升级到受支持的 nginx/Alpine 线并加版本断言。不要仅改 tag 名称，也不要固定一个未经扫描验证的 digest。

### 4.2 backend 镜像

当前 85 条仍来自 #64 前的分析，不能据此断言 `apt-get upgrade` 失败。先检查 post-#64 镜像的 `apt-cache policy`、实际包版本和新 SARIF，再决定是否需要 `dist-upgrade` 或调整基础镜像。

pebble 口径已修正：

- `/usr/bin/pebble` 共 7 条 Go stdlib 告警；
- **6 条 UNKNOWN + 1 条 MEDIUM，不是 7 条 HIGH**；
- 均基于旧 backend 镜像分析。

入口虽未调用 pebble，但删除基础镜像组件前仍应确认其来源、用途和上游镜像契约；不能把“未调用”直接等同于“可无条件删除”。

MyBatis 版本口径也已修正：

- `backend/pom.xml` 的 `mybatis-plus.version` 是 **3.5.18**；
- 原记录中的“mybatis-plus 3.5.19”有误，可能混淆了 MyBatis Core 3.5.19；
- 在做 OGNL/MyBatis 依赖覆盖前，先用 `dependency:tree` 确认实际解析树，并补充针对兼容性的测试。

### 4.3 CodeQL 两条

| 告警 | 位置 | 当前判断 | 下一步 |
| --- | --- | --- | --- |
| `#439` `js/unvalidated-dynamic-method-call` | `frontend/src/utils/consultSocket.ts:74` | #66 的 `Map.get()` 改法仍未满足查询 | 增加明确的 key/function 守卫并保留 11 帧穷尽校验；合并后由 push 复扫确认 |
| `#6` `js/xss-through-dom` | `deploy/demo/index.html:466` | 正则 URL 守卫未被 CodeQL 接受 | 优先切断 DOM 数据到 sink 的污点，例如使用脚本内受控素材映射；若 dismiss 必须记录可审计理由 |

`security.yml` 的 CodeQL 作业不在 PR 上运行，所以这两项只能在合并进 main 后由 push 分析确认。

### 4.4 周期扫描缺口

- `scheduled-quality.yml` 的镜像扫描受“main 近 7 天有提交”条件控制，空闲期不会重扫，告警可能长期滞留。
- 应将“漏洞库刷新驱动的镜像重扫”与“代码活动驱动的重型回归”拆开，至少保证镜像按固定周期扫描。
- `.trivyignore.yaml` 当前不存在。它虽然列在 `deploy.yml` 的 `paths-ignore` 中，但这不会创建任何 Trivy 忽略规则；若确需忽略机制，应显式接入扫描配置并记录理由与到期时间。

## 五、Actions 事件策略：已完成且保留的约束

GitHub 自 2026-12-02 起对公开仓库默认拦截 `pull_request_target`，曾导致 comment gate 和 Dependabot 本地化工作流出现 0 job、无日志的 `startup_failure`。问题已通过仓库级事件策略解决，不是 action 版本问题。

| 策略 ID | workflow_path | 放行事件 | 状态 |
| ---: | --- | --- | --- |
| 27597 | `.github/workflows/comment-quality-gate.yml` | `pull_request_target`、`schedule` | active |
| 27605 | `.github/workflows/localize-dependabot.yml` | `pull_request_target` | active |

相关落地：

- PR #59 已恢复 comment gate 并合并；#57、#58、#62、#63 也已合并。
- PR #63 已将 `.github/actions-policy-allowlist.json`、检查脚本和测试接入 `ci.yml`。
- 当时本地验证为门禁脚本测试 35/35 PASS，策略检查输出 passed。
- 新增或改名含 `pull_request_target` 的工作流，必须同步修改线上策略和仓库 allowlist，并用真实事件验证目标 check SUCCESS。
- 旧 `startup_failure` run 不会自动恢复，也不可 rerun；需要触发新事件。
- PR #60/#61 的 action 版本修复未解决根因，当前按既有决定保留，不在本次回滚。

分支保护已恢复三项必需检查、`enforce_admins` 和 CODEOWNERS 审核。PR 使用 `yuzhua-ai-bot` 创建；管理员合并、分支保护和 Actions 策略变更使用 `chake111` 管理员权限。

## 六、建议执行顺序

1. **恢复 114ef95 的生产部署**，记录服务器 compose 与 web unhealthy 的最终根因。
2. 若部署修复产生新提交，以最终提交重新构建镜像并运行完整 Compose 冒烟。
3. 对最终提交重跑 L4，上传同 category 的 web/backend SARIF，再重新统计镜像告警。
4. 按复扫结果处理剩余 OS 包和依赖漏洞，不再根据 `c92cc618` 的旧清单直接改 Dockerfile。
5. 通过独立 PR 修复 CodeQL `#439`、`#6`，合并后确认自动关闭。
6. 单独修复周期扫描与代码活动绑定的问题，保证空闲期仍能发现基础镜像新漏洞。

修改 Dockerfile 时继续遵守门禁约束：`check-gate-integrity.mjs` 会扫描 diff 新增行中的 `-DskipTests` 等参数，保留既有行原样，把新逻辑放在其他位置，并用本地预检避免无效 PR 往返。

## 七、核查命令与证据入口

```bash
# 当前仓库状态
git status --short --branch
git log -1 --oneline

# 当前部署失败
gh run view 48281007769 --repo chake111/yuzhua-pet-clinic
gh run view 48281007769 --repo chake111/yuzhua-pet-clinic --log-failed

# 当前开放告警
gh api repos/chake111/yuzhua-pet-clinic/code-scanning/alerts \
  --paginate \
  --jq '.[] | {number,state,rule:.rule.id,severity:.rule.security_severity_level,category:.most_recent_instance.category}'

# 镜像分析对应的 commit，避免把旧告警当成当前 main 实测
gh api repos/chake111/yuzhua-pet-clinic/code-scanning/analyses \
  --paginate \
  --jq '.[] | select(.category == "trivy-image-web" or .category == "trivy-image-backend") | {id,category,created_at,commit_sha,results_count}'

# 最终修复提交部署恢复后，再触发完整 L4；会改变外部 CI 状态，先确认
gh workflow run scheduled-quality.yml --repo chake111/yuzhua-pet-clinic --ref main
```

主要证据：

- 当前部署失败：https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48281007769
- #64 前最后一次镜像重扫：https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48266965998
- 12-06 首次阻断：https://github.com/chake111/yuzhua-pet-clinic/actions/runs/47642950628
- Code Scanning：https://github.com/chake111/yuzhua-pet-clinic/security/code-scanning
- Actions 策略 27597：https://github.com/chake111/yuzhua-pet-clinic/settings/actions/rules/27597
- Actions 策略 27605：https://github.com/chake111/yuzhua-pet-clinic/settings/actions/rules/27605
- 关键文件：`compose.yaml`、`deploy/web/Dockerfile`、`backend/Dockerfile`、`.github/workflows/deploy.yml`、`.github/workflows/scheduled-quality.yml`、`.github/workflows/security.yml`

## 八、收尾状态（2026-12-09 20:45）

Code Scanning 从 **418 条降到 1 条**，CodeQL 两条与全部 web 镜像告警已关闭。main 为合并 PR #67、#68 之后的提交，镜像扫描与 CodeQL 均已在 `8d2ab9e` 上复扫。

| 项目 | 结果 |
| --- | --- |
| `trivy-image-web` | **0 条**（复扫分析 `results_count=0`） |
| `trivy-image-backend` | 1 条（`CVE-2026-113730`，`app/lib/mybatis-3.5.19.jar`） |
| `/language:javascript-typescript` | **0 条**（#439、#6 已随 push 分析关闭） |
| `trivy-image-backend` 历史 85 条去向 | pebble 7 条随删除二进制消失，其余为旧 `c92cc618` 分析遗留，复扫后自然关闭 |

已落地的根因修复（PR #67、#68）：

1. **`js/unvalidated-dynamic-method-call`**：`consultSocket.ts` 帧校验从 `Map.get(raw.type)` 动态取函数改为 `switch` 静态分派，联合类型漏项直接编译失败，`Object.hasOwn` 拦原型链键名。
2. **`js/xss-through-dom`**：`deploy/demo/index.html` 截图水合改为 `data-shot` 白名单键 + 脚本内固定 `switch` 映射，`img.src` 不再由 DOM 文本决定；延后替换与两阶段热身时序不变。
3. **web 镜像 22 条**：1.28 线的 nginx 与 `nginx-module-*` 在 `/etc/apk/world` 里用 `nginx=1.28.3-r1` 互相钉死，只清 nginx 一项会被模块约束拉回、`apk add --upgrade` 也不可满足；改为 `nginx:1.30-alpine`（Alpine 3.24.4）后同构镜像实测全严重级别 0 条。上一版的 `apk version -t` 断言在 apk-tools 3 下用 `apk info -v` 取到的是描述文本，是失效断言，已删除。
4. **backend pebble 7 条**：Ubuntu 基础镜像自带 Canonical 的 ACME 测试服务，不经 deb 交付；运行时只跑 java，删除 `pebble`、`pebble-challtestsrv` 并断言不存在。
5. **`ognl` 依赖**：`pom.xml` 显式提升到 3.4.13（`dependency:tree` 已确认）。

### 仍未关闭的 1 条

`CVE-2026-113730`（ognl，MEDIUM）来自 `mybatis-3.5.19.jar` **内置的 `META-INF/maven/ognl/ognl/pom.properties`（version 3.4.4）**：MyBatis 把 ognl fork 重定位到 `org.apache.ibatis.ognl` 一起打包，字节码引用的是内置副本，外部 `ognl:3.4.13` 覆盖不到这份拷贝。MyBatis 当前最新版就是 3.5.19，没有声明 ognl ≥ 3.4.13 的版本，仓库内无法修复。

该 CVE 是利用条件是“应用评估不可信 OGNL 表达式且使用宽松 MemberAccess、并把 stricter-invocation 当沙箱”；本项目只跑 mapper 里的固定动态 SQL，不存在不可信表达式入口。等 MyBatis 发布内置 ognl ≥ 3.4.13 的版本后升级即可关闭，属于上游阻塞项，不做忽略或降级处理。

### 生产部署：已恢复

`Deploy` 在 `9dce544`、`8d2ab9e` 的失败与镜像无关，原因是服务器 compose 未同步（容器内 8080、宿主机 8088）。2026-12-09 22:40 已按第二节的备份与切换流程恢复，三容器 healthy、公网冒烟通过；根因修复见 `docs/修复计划-部署契约同源投递-20261209.md` 对应的 PR，合并后手动 `workflow_dispatch` 传已构建的 `image_tag` 完成首次同源发版。
