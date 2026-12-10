# 病历的一单一份由预约行锁与唯一索引维持

2026-12-10 起，[数据库迁移](../../sql/migrations/20261210_add_medical_record_unique_appointment.sql)将普通索引换为 `uk_medical_record_appointment`。索引覆盖所有病历行，包括逻辑删除行。

- 写病历先在调用方事务内锁定预约行，再查找有效病历并新增或修订。预约行锁保证判断和写入属于同一临界区。
- 后台更正由所属医生在原预约上修订。存量库有重复记录时，须先按业务确认结果物理归档重复行，再应用迁移和部署新镜像。
- 此前仅由预约行锁维持一单一份。新增唯一索引后，数据库也会拒绝同一预约的重复插入。

代码依据见 `MedicalRecordService.saveOrUpdateForAppointment`、`AppointmentService.lockForWrite` 和 `sql/01_schema.sql`。
