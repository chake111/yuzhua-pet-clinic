# 前端 CI 验收

## 基线

| 运行 | `frontend` | Stryker |
| --- | ---: | ---: |
| [PR #86](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48707651445/job/149722768329) | 24 分 23 秒 | 20 分 51 秒 |
| [main](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48721597735/job/149769068372) | 20 分 09 秒 | 16 分 41 秒 |

## ESLint、单测与依赖安装

- Windows 本地全量 lint 用时从 307.36 秒降到 15.61 秒，项目服务的扩展名配置更新从 18 次降到 1 次。交替 lint 两个 `.ts` 和两个 `.vue` 文件时，更新从 3 次降到 1 次。7 个 ESLint 规则元测试的单独采样耗时为 16.31 秒和 6.48 秒。本地耗时受同机任务影响。
- 在第一阶段提交上，普通单测和 LCOV 命令执行了同一组 178 个用例。LCOV 命令执行失败断言后退出 `1`，CLI 增量覆盖率夹具在低于 80% 时同样退出 `1`。
- 锁文件失配夹具使托管 `frontend` 的 `npm ci` 以 `EUSAGE` 退出 `1`。同阶段的独立栈浏览器检查通过。 [锁文件夹具](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48748350129) · [Compose 浏览器检查](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48746345352/job/149850800826)

## Stryker 文件选择

- 同一提交 `a72976b` 的两份原始报告按文件、起止位置、算子和替换内容逐项匹配。662 个变异体的判定一致，均为 547 个 `Killed`、115 个 `Survived`、0 个 `Timeout`、0 个 `NoCoverage` 和 0 个错误。旧 runner 的 Stryker 步骤用时 13 分 47 秒。 [对照 Job](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48747738372/job/149863879688) · [旧 runner 原始报告](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48747738372/artifacts/16501553983)
- 候选 runner 在独立 Job 中以并发度 4 完成 Stryker 门禁，用时 2 分 34 秒。26 个业务测试文件覆盖了 648 个可按文件选择的变异体。318 个变异体各运行 1 个文件，175 个各运行 2 个，155 个各运行 3 个。14 个变异体走全量路径，共执行 1,497 次测试文件。 [候选 Job](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48747738372/job/149855527111) · [原始报告和选择记录](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48747738372/artifacts/16501833981)
- 文件级变异分数为 `paymentDeadline.ts` 86.89%、`consultPanelState.ts` 80.93%、`appointmentViewState.ts` 100.00%。运行器夹具覆盖了模块顶层、悬空 Promise、定时器 mock、清理钩子、缺失或损坏映射，以及下一变异体的执行。测试进程启动错误与原始报告缺失样例均使门禁退出 `1`。

## 支付回归

本地生产构建使用 Playwright 1.60.0，1、2、4 个 worker 分别用时 51.83、42.30、26.42 秒。每次采样均通过 32 个不同的 `(round, scenario)` 并生成 8 张预期截图。缺失请求样例在 5,000 毫秒后报告轮次和场景并保存 trace。

托管缺失请求样例在 `round=0, scenario=success` 报出 5,000 毫秒超时，支付步骤退出 `1` 并上传 trace 与截图。锁文件失配样例在依赖安装步骤退出 `1`。 [支付样例](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48749869285/job/149862690325) · [锁文件样例](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48749898966/job/149862789923)

并发复跑复现了旧过期夹具的时序问题。页面在初始焦点断言前就跨过了 1,500 毫秒截止时间。修正后，过期用例先固定浏览器时间并验证支付按钮与焦点交互，再推进时间，验证过期后的按钮状态和零支付请求。 [复跑失败日志](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48752246031/job/149870662819) · [Playwright Clock](https://playwright.dev/docs/clock)

## 托管 runner 编排采样

以下采样来自同一提交 `f72d782`，Stryker 并发度为 4。热样本的 npm 和 Chromium 缓存均命中，冷样本均禁用了缓存恢复。正向支付样本均通过 32 个不同的场景并生成 8 张截图。表中 `frontend` 时长取 GitHub Job 的开始与完成时间，其余为步骤耗时。首批采样发现 Vite 的 ANSI 颜色码会分割预览地址，`f72d782` 修正了就绪检查。 [首批失败日志](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48748326233/job/149857502480)

| 门禁并发 | 支付 worker | 缓存 | `frontend` | Stryker | 构建 | Playwright 初始化 | 支付回归 | 运行 |
| ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 2 | 1 | 热 | 5:19 | 249.53 秒 | 37.89 秒 | 24 秒 | 102.60 秒 | [48749700733](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48749700733) |
| 2 | 2 | 热 | 4:17 | 175.94 秒 | 28.84 秒 | 38 秒 | 58.10 秒 | [48749727717](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48749727717) |
| 2 | 4 | 热 | 4:19 | 205.90 秒 | 32.39 秒 | 25 秒 | 45.19 秒 | [48749748802](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48749748802) |
| 2 | 4 | 热 | 5:23 | 259.00 秒 | 40.63 秒 | 26 秒 | 52.05 秒 | [48750427730](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48750427730) |
| 2 | 4 | 热 | 5:14 | 265.64 秒 | 41.85 秒 | 18 秒 | 50.77 秒 | [48750435444](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48750435444) |
| 1 | 4 | 热 | 5:28 | 203.76 秒 | 13.48 秒 | 16 秒 | 21.01 秒 | [48749780316](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48749780316) |
| 4 | 4 | 热 | 3:47 | 180.57 秒 | 45.08 秒 | 29 秒 | 46.07 秒 | [48749812381](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48749812381) |
| 4 | 4 | 热 | 5:17 | 272.97 秒 | 68.99 秒 | 19 秒 | 62.52 秒 | [48750998309](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48750998309) |
| 4 | 4 | 热 | 5:01 | 264.06 秒 | 65.94 秒 | 19 秒 | 62.67 秒 | [48751006745](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48751006745) |
| 2 | 4 | 冷 | 3:48 | 186.00 秒 | 31.40 秒 | 18 秒 | 45.96 秒 | [48749835613](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48749835613) |
| 4 | 4 | 冷 | 5:19 | 276.37 秒 | 69.00 秒 | 23 秒 | 65.69 秒 | [48751014565](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48751014565) |

支付 worker 为 4 时，两组热复跑各有 3 次成功且无 Job 超时。门禁并发为 2 时中位数为 5:14，范围为 4:19–5:23。门禁并发为 4 时中位数为 5:01，范围为 3:47–5:17。

## Stryker 并发采样

以下采样来自同一提交 `cabbc19`，npm 和 Chromium 缓存均命中，支付 worker 为 4。

| 门禁并发 | Stryker worker | `frontend` | Stryker | 构建 | Playwright 初始化 | 支付回归 | 运行 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 4 | 2 | 4:06 | 210.35 秒 | 36.70 秒 | 18 秒 | 37.22 秒 | [48751286578](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48751286578) |
| 4 | 4 | 4:13 | 179.77 秒 | 45.38 秒 | 38 秒 | 49.62 秒 | [48751294824](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48751294824) |
| 4 | 6 | 4:02 | 204.42 秒 | 69.77 秒 | 22 秒 | 62.15 秒 | [48751303309](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48751303309) |
| 4 | 8 | 3:59 | 174.99 秒 | 76.30 秒 | 36 秒 | 64.81 秒 | [48751312232](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48751312232) |
| 2 | 6 | 4:00 | 151.76 秒 | 34.35 秒 | 40 秒 | 48.75 秒 | [48751321289](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48751321289) |

默认配置为 2 条门禁任务链、4 个支付 worker、6 个 Stryker worker。与使用 4 条门禁任务链和 8 个 Stryker worker 的样本相比，整条 Job 耗时相差 1 秒，构建、支付和变异步骤用时均更短。6 个 Stryker worker 的候选报告再次匹配全部 662 个变异体。所选配置的冷、热复跑汇总和 PR 必需检查的完成顺序记录在 [PR #88](https://github.com/chake111/yuzhua-pet-clinic/pull/88)。

本地 L1 分阶段通过，L2 完整通过。L2 执行了 MySQL 集成测试、双端覆盖率与变异门禁、仓库规则检查、查重和 Compose 配置校验。
