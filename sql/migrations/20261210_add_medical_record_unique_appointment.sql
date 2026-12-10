-- 存量库升级。先备份，再在低峰执行。
-- 查重覆盖全表，包括逻辑删除行。发现重复时先物理归档重复行，保留业务确认的病历。
SELECT `appointment_id`, COUNT(*) AS `row_count`
FROM `medical_record`
GROUP BY `appointment_id`
HAVING COUNT(*) > 1;

-- 单条 DDL 原子换索引。并发写入产生重复时，DDL 会失败并保留旧索引。
ALTER TABLE `medical_record`
    DROP INDEX `idx_appointment`,
    ADD UNIQUE KEY `uk_medical_record_appointment` (`appointment_id`),
    ALGORITHM = INPLACE, LOCK = NONE;
