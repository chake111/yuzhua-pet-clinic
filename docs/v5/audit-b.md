# V5 预约、履约与交易审查

基线 a5cc270，JDK 25。2026-12-12 首轮在 B 独立工作树执行 `mvn -o -B -ntp -Dtest=SchedulePolicyTest,AppointmentPolicyTest,AppointmentServiceTest,DoctorScheduleServiceTest,AppointmentSweepTaskTest test`，72 项通过，耗时 95 秒。以下实际结果来自基线代码和原测试断言。未请求线上交易。

| 用户问题 | 复现步骤 | 期望结果 | 实际结果 | 代码位置（com/yuzhua 下） | 影响范围 | 修复建议 | 回归用例 |
|---|---|---|---|---|---|---|---|
| P0 17:59 挂号，18:20 付款，谁接诊 | 选 18 时结束的排班，结束前 1 分钟下单 | 截止时拒绝挂号，留足核实和到院时间 | 结束当刻仍可约，付款截止另加 30 分钟 | domain/policy/SchedulePolicy.java:45，service/AppointmentService.java:608 | 当日预约 | 服务端固化挂号、报到窗口 | 时刻前后、同一瞬间、窗口不足 |
| P0 没到院为何能被接诊，已报到为何隔日失约 | 未来预约付款后医生接诊，另留一张已到院订单跨日 | 报到后仅本人接诊，已到院订单进入待处置 | 仅验证付款与日期，缺少报到记录 | service/AppointmentService.java:292,469，service/AppointmentServiceTest.java:581,667 | 医患与前台 | 行锁内验证报到窗口并审计 | 同时取消与报到、重复报到、跨日 |
| P0 医生停诊后旧订单仍收钱 | 先占号，再由院方取消整场并尝试付款 | 未付款关闭，已付款原路退，接诊中人工干预 | 只有停止放号，已有单继续履约 | service/DoctorScheduleService.java:298，service/AppointmentService.java:225 | 整场停诊 | 明确区分暂停放号与取消门诊，逐单幂等处置 | 关闭后迟到收款、重复操作、恢复出诊 |
| P0 修改价格后按哪笔金额收款 | 读旧挂号页、调价、提交，已下单后再调价 | 旧页确认变价，支付按快照 | 下单直接读当前医生价格，表单无版本 | service/AppointmentService.java:215，dto/AppointmentForm.java | 旧页面 | 校验条件版本，固化金额 | 变价未确认拒单、已下单保持原额 |
| P0 已经退款为何渠道无记录 | 已付款单同时由医患取消 | 只退号一次且退款可核验 | 直接置已退款，旧种子含支付宝样例 | service/AppointmentService.java:266，sql/02_data.sql:196 | 旧库、新交易 | 历史单标记 LEGACY_MOCK，新增支付尝试及退款单 | 并发取消、回调丢失、退款响应丢失 |
| P0 两次付款遇到同一笔超时 | 29:59 支付，30:00 通知未知，另一渠道也付款 | 最多保留至第 32 分钟，有效入账一笔 | 同步改字段，超时扫表直接取消，租约长达 300 秒 | task/AppointmentSweepTask.java:29，service/AppointmentService.java:449 | 关单和放号 | 独立尝试、数据库截止线、短周期查单、退款对账 | MQ 失联、租约持有者退出、迟到付款 |
| P1 最后一号超时重试能找回吗 | 末号落库应答丢失，跨端刷新后改院 | 查回原单且只扣一次 | 服务器按用户键回放，页面重载后键改变 | service/AppointmentService.java:91,484，frontend/src/views/client/Booking.vue:48 | 弱网下单 | C 持久化未决意图，A 增加宠物冲突锁，B 超时关闭后保留原单 | 原键重放已取消单，末号 20 并发 |
| P1 两个旧页面同时调号 | A 调号，B 仍提交原快照 | 拒绝旧版本并刷新 | expectedTotalNum 可选，部分提交缺少并发依据 | service/DoctorScheduleService.java:128 | 排班编辑 | 前端携带旧总量，锁内核对时段与起止时间 | 连续编辑、调低至有效订单以下 |

二轮交叉审查。A 确认同宠冲突和价变版本校验，C 指出弱网重试须在余量检查前恢复原意图，D 指出只校验上传路径会跨宠物引用。重放确认原单时不再绑定附件或发布新事件。停止放号保留既有预约和付款，取消门诊关闭未付单且退款。院方关闭与支付回调按同一预约行锁串行，报到后跨日保留现场处置，核实与超时释放按数据库绝对时刻独立执行。
