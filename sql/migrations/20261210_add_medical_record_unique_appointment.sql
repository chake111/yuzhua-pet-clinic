SELECT `appointment_id`, COUNT(*) AS `row_count`
FROM `medical_record`
GROUP BY `appointment_id`
HAVING COUNT(*) > 1;

ALTER TABLE `medical_record`
    DROP INDEX `idx_appointment`,
    ADD UNIQUE KEY `uk_medical_record_appointment` (`appointment_id`),
    ALGORITHM = INPLACE, LOCK = NONE;
