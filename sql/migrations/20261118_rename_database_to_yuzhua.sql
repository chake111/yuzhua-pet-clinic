CREATE DATABASE `yuzhua` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;

SELECT 'before.sys_user'         AS table_name, COUNT(*) AS row_count FROM `pet_clinic`.`sys_user`
UNION ALL SELECT 'before.pet',               COUNT(*) FROM `pet_clinic`.`pet`
UNION ALL SELECT 'before.department',        COUNT(*) FROM `pet_clinic`.`department`
UNION ALL SELECT 'before.doctor',            COUNT(*) FROM `pet_clinic`.`doctor`
UNION ALL SELECT 'before.admin_user',        COUNT(*) FROM `pet_clinic`.`admin_user`
UNION ALL SELECT 'before.doctor_schedule',   COUNT(*) FROM `pet_clinic`.`doctor_schedule`
UNION ALL SELECT 'before.appointment',       COUNT(*) FROM `pet_clinic`.`appointment`
UNION ALL SELECT 'before.consult_session',   COUNT(*) FROM `pet_clinic`.`consult_session`
UNION ALL SELECT 'before.consult_message',   COUNT(*) FROM `pet_clinic`.`consult_message`
UNION ALL SELECT 'before.medical_record',    COUNT(*) FROM `pet_clinic`.`medical_record`
UNION ALL SELECT 'before.doctor_review',     COUNT(*) FROM `pet_clinic`.`doctor_review`
UNION ALL SELECT 'before.notice',            COUNT(*) FROM `pet_clinic`.`notice`
UNION ALL SELECT 'before.scheduler_lease',   COUNT(*) FROM `pet_clinic`.`scheduler_lease`;

RENAME TABLE
  `pet_clinic`.`sys_user`         TO `yuzhua`.`sys_user`,
  `pet_clinic`.`pet`              TO `yuzhua`.`pet`,
  `pet_clinic`.`department`       TO `yuzhua`.`department`,
  `pet_clinic`.`doctor`           TO `yuzhua`.`doctor`,
  `pet_clinic`.`admin_user`       TO `yuzhua`.`admin_user`,
  `pet_clinic`.`doctor_schedule`  TO `yuzhua`.`doctor_schedule`,
  `pet_clinic`.`appointment`      TO `yuzhua`.`appointment`,
  `pet_clinic`.`consult_session`  TO `yuzhua`.`consult_session`,
  `pet_clinic`.`consult_message`  TO `yuzhua`.`consult_message`,
  `pet_clinic`.`medical_record`   TO `yuzhua`.`medical_record`,
  `pet_clinic`.`doctor_review`    TO `yuzhua`.`doctor_review`,
  `pet_clinic`.`notice`           TO `yuzhua`.`notice`,
  `pet_clinic`.`scheduler_lease`  TO `yuzhua`.`scheduler_lease`;


SELECT COUNT(*) AS table_count
FROM information_schema.tables
WHERE table_schema = 'yuzhua';

SELECT schema_name
FROM information_schema.schemata
WHERE schema_name IN ('pet_clinic', 'yuzhua')
ORDER BY schema_name;

SELECT 'after.sys_user'          AS table_name, COUNT(*) AS row_count FROM `yuzhua`.`sys_user`
UNION ALL SELECT 'after.pet',               COUNT(*) FROM `yuzhua`.`pet`
UNION ALL SELECT 'after.department',        COUNT(*) FROM `yuzhua`.`department`
UNION ALL SELECT 'after.doctor',            COUNT(*) FROM `yuzhua`.`doctor`
UNION ALL SELECT 'after.admin_user',        COUNT(*) FROM `yuzhua`.`admin_user`
UNION ALL SELECT 'after.doctor_schedule',   COUNT(*) FROM `yuzhua`.`doctor_schedule`
UNION ALL SELECT 'after.appointment',       COUNT(*) FROM `yuzhua`.`appointment`
UNION ALL SELECT 'after.consult_session',   COUNT(*) FROM `yuzhua`.`consult_session`
UNION ALL SELECT 'after.consult_message',   COUNT(*) FROM `yuzhua`.`consult_message`
UNION ALL SELECT 'after.medical_record',    COUNT(*) FROM `yuzhua`.`medical_record`
UNION ALL SELECT 'after.doctor_review',     COUNT(*) FROM `yuzhua`.`doctor_review`
UNION ALL SELECT 'after.notice',            COUNT(*) FROM `yuzhua`.`notice`
UNION ALL SELECT 'after.scheduler_lease',   COUNT(*) FROM `yuzhua`.`scheduler_lease`;
