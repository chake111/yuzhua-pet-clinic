# V5 C 侧业务审查

基线 `a5cc270`。首轮按登记、挂号、接诊、问诊、排班与治理的正常流程核对角色。第二轮复核授权过期、并发、恢复、终态和后台例外。以下为代码路径推演，表中复现步骤供隔离栈回归。Java 路径相对 `com/yuzhua`，前端相对 `frontend/src`。

| 用户问题 | 复现步骤 | 期望结果 | 实际结果 | 代码位置 | 影响范围 | 修复建议 | 回归用例 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 前台能看到同主人的另只宠物吗 | A、B 两院各一只，A 查主人详情 | 仅 A 相关档案 | 详情按主人取全部宠物 | service/AdminUserDetailQuery.java:18 | P0 共享档案 | 依据宠物本院关系过滤，限制字段和演示权限 | 跨院及演示对查、列表总数与详情一致 |
| 演示医生能看真实患者吗 | 真实宠主指定演示医生发问诊，公开医生接诊 | 空间隔离 | 创建时仅按医生 ID 和启用状态查找 | service/ConsultService.java:85 | P0 公开体验 | 账号、诊疗、媒体与统计都校验空间 | 双向按 ID 访问，演示医生尝试读真实病历 |
| 未报到或会话一直开着能长期看跨院历史吗 | 提前接诊未来已付款预约、问诊后一直不关闭 | 有效窗口及授权内只读 | 当前按接诊状态授权，无单独授权有效期 | service/ClinicalService.java:48、AppointmentService.java:292 | P0 临床调阅 | 报到、授权、到期、处置和附件联动 | ClinicUxIT:32 加未来预约、撤销、过期 |
| 诊室已关门还能屯号吗 | 17:59 约 18:00 时段，18:20 付款 | 截止后停止接单 | 预约只判断排班结束，支付独立加 30 分钟 | domain/policy/SchedulePolicy.java:45、service/AppointmentService.java:608 | P0 履约 | 截止、到期及核实区间一致 | 截止前后一秒、午夜、晚到账 |
| 批量排班后医生临时停诊谁处理旧单 | 批量排班，已有订单后停诊或更换医生 | 原单可追溯，受影响患者有处理结果 | 只改变停诊状态，已有预约不能改归属 | service/DoctorScheduleService.java:174,215,298 | P0 已约患者 | 新号关闭，已有预约纳入异常处置 | DoctorScheduleServiceTest:243,407,502 加停诊与付款冲突 |
| 保存病历失败后刷新能接着写吗 | 接诊、保存失败、立即刷新，切患者重试 | 按订单恢复，保持未保存提示 | 草稿在监视、卸载时写入，服务成功后清除。需验证切换期间结果归属 | views/admin/Workbench.vue:64,114、composables/useFormDraft.ts:25 | P1 临床工作台风险 | 保留失败草稿并核验订单 ID | 强制网络失败后同账号刷新，另患者无草稿 |
| 换宠物还会带出上一只的图吗 | 同一医生 A 写症状上传，切换 B 并恢复草稿 | 按宠物隔离 | 草稿只区分业务与医生，表单内容保留 | views/client/Booking.vue:69、NewConsult.vue:35 | P0 错误诊疗资料 | 切换前保存原宠物草稿，重建上传及授权状态 | A/B 切换、迟到上传、换号与会话过期 |
| 请求超时后刷新为什么又要付款 | 提交成功后断网，刷新或改选医生 | 找回原单 | 幂等键在内存，页面重建后更换 | views/client/Booking.vue:48,220 | P1 下单恢复 | 提交前留摘要，按本人幂等键恢复 | 弱网、跨院返回、取消和明确另约 |
| 最后一个号同时重试会不会变成约满 | 余量 1，同键并发 20 次 | 所有调用同一 ID，扣一次 | 原有数据库锁与回读有保障。预扣直拒会破坏保障 | service/AppointmentService.java:91,137 | P0 库存改造风险 | 同键先协调，预扣失败回数据库判定，重放补偿 | IdempotencyIT:69,140 加末号和重启 |
| A 院建议转 B 看诊，医生能知道哪只宠物吗 | 建议卡跳转挂号，改选其他医生 | 保留来源、宠物和服务，受权读小结 | 卡片只传医生 ID | components/ConsultPanel.vue:348 | P1 交接 | 转诊单绑定预约，授权可撤销 | 错宠物、换医生、处置及过期 |
| 两台设备分别连不同节点时哪台收到消息 | 账号跨节点重登，旧连接迟到关闭 | 新连接存活，正确投递 | 注册和房间分发只在本节点，重启重置全库在线态 | websocket/ConsultWebSocketHandler.java:260,487、service/ConsultService.java:486 | P1 通信 | 连接代次、TTL 与跨节点校验 | ConsultSocketRegistryTest:30、ConsultWebSocketIT:157 扩展双节点 |
| 消息应答丢了重发会重复吗 | CHAT 提交后断网，使用原请求重发 | 一条消息及一次未读 | ACK 关联 ID 重建后从 1 开始，落库未去重 | realtime/consultSocket.ts:279、websocket/ConsultWebSocketHandler.java:445 | P1 消息 | 独立持久化发送 ID | 重发、同 ID 异文、两个账号相同 ID |

## 第二轮交叉复核

- D 的图片风险涉及结束问诊后的历史与直链。前端在 HISTORY 重验已隐藏记录，见 `domain/consultPanelState.ts:233` 及 `tests/reconcile.test.mjs:5`。Redis 订阅断开且 WS 持续在线时需重新拉取，读取附件时仍由存储入口复核当前权限。
- 医生账号禁用后，入站逐帧和投递前已有校验，见 `websocket/ConsultWebSocketHandler.java:155`、`ConsultDeliveryGuard.java:44`、`ConsultWebSocketIT:266,280`。跨节点转发与重连也必须在接收人作用域复核。存量空闲连接由心跳收敛。
- B 的停诊、隔日未到诊风险已与 `AppointmentMapper.java:33` 及排班原逻辑交叉核对，验收需覆盖停止放号后旧订单处置。
- 本轮 Node 22.23.2 在独立工作树执行 admin-ux、consult-governance、consult-send、consult-socket、doctor-schedules、drafts、idempotencyKey、reconcile、schedule-period、schedule-rules.property、schedule-time 共 11 份测试，68/68 通过。表中 Java 测试为静态审阅时定位的回归入口，新增场景另行验证。

## 实施后复验

[双节点问诊、预约恢复、压测原始数据和集成验收记录](evidence-c/README.md)
