# V5 本地验证记录

2026-12-12 在临时数据库和本地合成数据上验证。测试基线包含 `3884abd` 的上下文与 `87459b8` 的附件回归。上线条件见[部署、备份与回退](部署备份与回退.md)。

## 图片与接诊权限

用 Temurin 25 在 `backend` 运行以下命令。首次 30 项通过，追加令牌与上下架用例后第二轮 10 项通过，去重共 32 项。两次均无失败或跳过。

```sh
mvn -B -ntp -Dtest=ObjectFileIT,ClinicReceptionIT,SeaweedProxyIT,ArchitectureRulesTest,LegacyFileMigrationIT,FileStorageServiceTest test
mvn -B -ntp -Dtest=ObjectFileIT,ClinicReceptionIT test
```

| 夹具 | 环境与结果 |
| --- | --- |
| SeaweedProxyIT | 真实 `chrislusf/seaweedfs:4.57` 容器限额 200 MiB，两层 `nginx:1.30-alpine`。5 MiB 签名 PUT 成功，多 1 字节返回 413。等长内容重放后旧 ETag 读取失败。受保护路径仍返回原字节并禁止缓存。无签名访问返回 4xx，反向读写返回 405。两层代理日志均未出现签名参数。 |
| ObjectFileIT | MySQL 8.0 Testcontainers 与模拟对象存储。确认前令牌失效，旧令牌访问和确认返回 401，同一账号重新登录可继续。校验和、对象版本、用途和院区错误均被拒绝。事务回滚可重新绑定，已绑定对象不可换目标。 |
| ObjectFileIT | 本院接诊、跨院授权、24 小时边界、撤权及审计记录逐项核验。前台无权读私有图。消息隐藏、问诊屏蔽、公告下架、医生停诊、评价匿名及删除动作改变后续签发结果。 |
| ClinicReceptionIT | 前台可查本院预约与联系电话，列表及嵌套响应未返回病情或宠物私有资料。病历、问诊接口返回 403，其他院区预约返回 404，总部仍可查。 |
| LegacyFileMigrationIT | 旧图迁移校验失败后数据库回滚。再次迁移核对源字节、种子路径和幂等计数。演示空间关闭后等待原上传签名失效，11 分钟时清理记录。 |

已签发的读取地址最长仍可使用 45 秒。新签发按当前权限判定。上传地址有效期为 5 分钟，临时对象清理预留 10 分钟，未绑定图片超过 24 小时进入清理。

## 位置推荐与前端

```sh
node --test frontend/tests/files.test.mjs frontend/tests/nearby.test.mjs frontend/tests/nginx-headers.test.mjs
```

9 项通过。覆盖定位拒绝、超时、手选优先、模拟定位、10 公里提醒、上传中切换身份、缺少对象版本、超限图片、历史预览失效和代理配置。单独运行 `frontend/tests/nearby.browser.mjs` 时，以无头浏览器访问本机 Vite 生产构建预览，给脚本传入环回地址。接口与坐标均由夹具模拟。

- 首页请求按距离排序。迟到的定位回调保留用户手选。请求、浏览器存储和页面地址均未出现测试用户的经纬度。地图链接仅含虚构院区坐标。
- 全院线上问诊未触发定位或院区排序。转到线下挂号时保留宠物、推荐单和服务项目。
- 前台能看预约联系信息。直达病历、问诊页时转回预约列表，未发起私有图片或诊疗详情请求。
- 医生为患者甲同时选择三张图，前两张并行上传，第三张等待。一张失败时阻止保存，单独重试后持有三条稳定引用。患者乙没有附件。
- 医生分别为两位患者填写主诉和诊断。首次保存均返回模拟业务错误，两次刷新分别恢复原患者内容。回到甲重试成功，从今日队列选择乙时恢复乙的草稿。乙保存成功后再次刷新，无草稿提示。四次提交的预约编号、主诉、诊断和附件全部匹配。
- `npm run lint`、`npm run build` 和 `npm run bundle-budget` 通过。该基线首屏关键路径为 86,992 B，门禁上限为 87,040 B。旧生成类型缺少医生的院区字段。用 `OpenApiContractTest -Dopenapi.update=true` 和 `npm run api:gen` 临时同步后，契约测试 3 项和 `npm run typecheck` 通过。生成文件由集成分支统一提交。

## 部署与迁移探针

- `python -B tools/v5-schema-smoke.py` 在断网的 `mysql:8.4` 容器中执行。依次读取 `a5cc270` 旧库、应用 a/b/c/d 四份迁移、重新执行全新初始化，返回 `4 → 0 → 0 → 0 → 5 → 5`。中间不完整状态阻止激活。
- 断网 `python:3.12-slim` 环境中，`.github/scripts/v5-gate.test.py` 通过 3 项，`.github/scripts/deploy-release.test.py` 通过 10 项。使用合成记录验证候选版本、时长、重启、OOM、镜像和配置摘要等门禁。`node .github/scripts/check-deploy-contract.mjs` 通过。
- 生产放行还需合并后的同一正式镜像完成两小时限额验证，并复核封写、备份恢复、支付回调及对账结果。本轮只在本地验证脚本与隔离服务。
