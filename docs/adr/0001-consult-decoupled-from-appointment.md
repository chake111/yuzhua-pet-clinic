# 图文问诊与到院预约独立

- 图文问诊免费发起，不占号源、不走预约支付。

- “建议到院”保存为 `SUGGEST` 消息，由前端引导另行挂号，不自动建预约或病历。

代码依据：`ConsultService.create/send`、`frontend/src/components/ConsultPanel.vue`。

Stage 2 移除了 `AppointmentVo.sessionId`。当前 `sql/01_schema.sql` 保留 `consult_session.appointment_id` 与对应唯一索引，以兼容旧数据。
