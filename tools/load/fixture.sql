USE `yuzhua`;
SET NAMES utf8mb4;

DELETE FROM `appointment` WHERE `schedule_id` IN (9001, 9002);
DELETE FROM `doctor_schedule` WHERE `id` IN (9001, 9002);
DELETE FROM `pet` WHERE `id` BETWEEN 90001 AND 90100;
DELETE FROM `sys_user` WHERE `id` = 9001;
DELETE FROM admin_user WHERE workspace_id = 1 AND username = 'itload_doctor' AND doctor_id = 9001;
DELETE FROM `doctor` WHERE `id` = 9001;
DELETE FROM `department` WHERE `id` = 9001;

INSERT INTO `department` (`id`, `name`, `code`, `status`)
VALUES (9001, 'IT内科', 'IT9001', 1);

INSERT INTO `doctor` (`id`, `name`, `department_id`, `consultation_fee`, `status`)
VALUES (9001, 'IT医生', 9001, 80.00, 1);

INSERT INTO admin_user (username, password, real_name, role, doctor_id, clinic_id, status)
VALUES ('itload_doctor', '$2a$10$0yzLXUNo8OV8t9fBdTlYFumqcM4IBAsInS.neeSzPwQvEtLKjvIGm', 'IT医生', 'DOCTOR', 9001, 1, 1);

INSERT INTO `doctor_schedule`
    (`id`, `doctor_id`, `work_date`, `period`, `start_time`, `end_time`,
     `total_num`, `remain_num`, `last_queue_no`, `status`)
VALUES
    (9001, 9001, DATE_ADD(CURDATE(), INTERVAL 2 DAY), 3, '18:00:00', '21:30:00',
     100, 100, 0, 1);

INSERT INTO `doctor_schedule`
    (`id`, `doctor_id`, `work_date`, `period`, `start_time`, `end_time`,
     `total_num`, `remain_num`, `last_queue_no`, `status`)
VALUES
    (9002, 9001, DATE_ADD(CURDATE(), INTERVAL 3 DAY), 2, '13:30:00', '17:30:00',
     20, 20, 0, 1);

INSERT INTO `sys_user`
    (`id`, `username`, `password`, `nickname`, `phone`, `status`, `token_version`)
VALUES
    (9001, 'itload', '$2a$10$0yzLXUNo8OV8t9fBdTlYFumqcM4IBAsInS.neeSzPwQvEtLKjvIGm',
     'IT压测用户', '13900009002', 1, 1);

INSERT INTO `pet` (`id`, `user_id`, `name`, `species`, `deleted`)
WITH RECURSIVE `seq` (`n`) AS (
    SELECT 1
    UNION ALL
    SELECT `n` + 1 FROM `seq` WHERE `n` < 100
)
SELECT 90000 + `n`, 9001, CONCAT('IT宠物', LPAD(`n`, 3, '0')), '猫', 0
FROM `seq`;
