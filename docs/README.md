# 文档索引

## 产品与设计

- [design.md](design.md)：用户端布局、色彩、组件与交互约定
- [context.md](context.md)：领域词汇表，统一“宠物主人 / 医生 / 预约单 / 号源 / 问诊会话”等说法
- [adr/](adr/)：关键取舍的架构决策记录
- [designs/](designs/)：专项技术设计方案（[冷启动瘦身与资产交付](designs/frontend-cold-start-optimization.md)、[代码质量与工程护栏](designs/code-quality-guardrails.md)、[加载态骨架屏重构](designs/frontend-skeleton-and-ux-refactoring.md)、[测试工程体系改造](designs/testing-engineering-overhaul.md)）
- [品牌沿革.md](品牌沿革.md)：旧名到新名的映射、刻意保留的旧名残留与审计说明

## 接口与数据

- [接口文档.md](接口文档.md)：统一响应结构、鉴权约定、按端分组的接口清单、WebSocket 帧协议
- [数据模型.md](数据模型.md)：表职责、逻辑外键、关键字段与索引；由 `tools/gen_data_model.py` 从建表脚本生成

## 部署

- [部署步骤.md](部署步骤.md)：环境要求、建库、启动、生产构建、自动部署与常见问题
- [上线与演示视频记录-20261121.md](上线与演示视频记录-20261121.md)：2026-11-21 生产上线与演示视频收尾过程、排障及证据索引

## 界面截图

- [screenshots/](screenshots/)：用户端、后台与医生端的界面截图