# 文档索引

## 预约与问诊

- [连锁医院运营](operations/连锁医院运营.md) 介绍宠主、医生、院区前台和总部如何协作。
- [业务规则与架构](architecture/README.md) 说明预约、支付和就诊状态如何变化，以及谁可以查看病历。
- [业务审查报告](reviews/现有系统业务审查报告.md) 和 [问题清单](reviews/业务审查问题清单.md) 记录原有流程的反例与修复依据。

## 品牌

- [品牌沿革.md](品牌沿革.md)：旧名到新名的映射、刻意保留的旧名残留与审计说明

## 接口与数据

- [OpenAPI 契约](../contracts/openapi.json)
- [建表脚本](../sql/01_schema.sql)。运行 `python tools/gen_data_model.py` 可导出字段与索引清单。

## 部署

- [多院区部署、备份与回退](operations/部署备份与回退.md) 覆盖存量数据库迁移、附件、支付消息和故障恢复。
- [部署步骤.md](部署步骤.md)：本地开发、历史单院部署与常见问题
- [上线与演示视频记录-20261121.md](上线与演示视频记录-20261121.md)：2026-11-21 生产上线与演示视频收尾过程、排障及证据索引

## 界面截图

- [screenshots/](screenshots/)：用户端、后台与医生端的界面截图

## 测试与性能

- [多院区复验与源码定位](test-evidence/20261213-clinic-operations/README.md) 覆盖停诊交接、退款、院区归属和新旧版本的对应关系。
- [验收记录](test-evidence/20261212-integration/验收记录.md) 列出验证环境、通过项和待验证场景。
- [抢号与跨节点问诊](test-evidence/20261212-booking-consult/README.md) 和 [资源限制下的性能对照](test-evidence/20261212-resource-limits/README.md) 提供测试条件、逐轮数据和复算命令。

## 项目复盘

- [项目经历](项目经历.md) · [简历与验证范围](career/简历.md) · [面试与技术决策](career/面试与技术决策.md)
