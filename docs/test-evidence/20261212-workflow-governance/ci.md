# PR 首轮必需检查

首轮之后，预检重试修正提交 `d150ce6993fe2415e897d4a16b2dcc72879f47b8` 复跑默认双链 L2。17 步全部通过，工具内部计时 409.823 秒，含 62 个仓库脚本测试、224 个前端测试、1,245 个后端单测与 46 个 IT。PIT 用时 33.281 秒，Stryker 用时 228.713 秒。

2026-12-12，以下时间均为北京时间。PR #91 首轮检出 `77290f87a807432a18d8980a0f28a801aad03fb4`，基线为 `61975e70c1a1566f23ba0372f8eaeab88815820b`，四项必需检查通过。

| 起止点或任务 | [PR #90](https://github.com/chake111/yuzhua-pet-clinic/pull/90) | [PR #91 首轮](https://github.com/chake111/yuzhua-pet-clinic/pull/91) |
| --- | ---: | ---: |
| PR 创建 | 12:59:57 | 15:50:56 |
| CI 工作流创建 | 13:00:01 | 15:50:59 |
| 最后一项必需检查完成 | 13:05:12 | 15:56:18 |
| PR 创建至全绿 | 315 s | 322 s |
| CI 创建至全绿 | 311 s | 319 s |
| 前端开始至 frontend 汇总通过 | 308 s | 316 s |
| backend | 182 s | 201 s |
| compose-build-and-smoke | 247 s | 269 s |
| Trivy FS Scan | 56 s | 54 s |

[本轮 CI](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48949119604) 的前端常规任务用时 101 秒，变异任务 304 秒，两项同时开始。汇总等待 3 秒，执行 9 秒。相比[上轮 CI](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48933768846)，本次前端路径增加 8 秒。单轮数据包含运行器及缓存差异，前端并行方案的提速目标尚待验证。

[本轮 Docker](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48949119484) 使用 Bake 构建两个本地镜像，共 126 秒。两次 Trivy 镜像扫描分别为 29 和 14 秒，隔离主流程为 11 秒，均通过。[文件系统扫描](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48949119528) 独立运行。对照见[上轮 Docker](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48933768780)和[上轮文件系统扫描](https://github.com/chake111/yuzhua-pet-clinic/actions/runs/48933768798)。

首次运行 pr-watch 时 GitHub 查询遇到 EOF。补充临时故障重试后，以首轮 SHA 重新监测，15:56:37 返回 READY_FOR_REVIEW，距全绿约 20 秒。轮询间隔为 10 秒，网络和复核提交所需的时间另计。后续推送按各自 CI 创建时间计时，最新结果见 [PR 检查页](https://github.com/chake111/yuzhua-pet-clinic/pull/91/checks)。
