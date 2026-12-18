USE `yuzhua`;
SET NAMES utf8mb4;

UPDATE `sys_user`
SET `status` = 1, `deleted` = 0
WHERE `id` = 1 AND `username` = 'zhangsan';

UPDATE `pet`
SET `deleted` = 0
WHERE `id` = 11 AND `user_id` = 1;

UPDATE `doctor`
SET `status` = 1, `deleted` = 0
WHERE `id` = 13;

UPDATE `admin_user`
SET `status` = 1, `deleted` = 0
WHERE `username` IN ('admin', 'doctor13');

DELETE cm
FROM `consult_message` cm
JOIN `consult_session` cs ON cs.id = cm.session_id
WHERE cs.user_id = 1 AND cs.doctor_id = 13;

DELETE FROM `consult_session`
WHERE `user_id` = 1 AND `doctor_id` = 13;

DROP TEMPORARY TABLE IF EXISTS `tmp_demo_del_appt`;
CREATE TEMPORARY TABLE `tmp_demo_del_appt` (`id` BIGINT PRIMARY KEY);

INSERT INTO `tmp_demo_del_appt` (`id`)
SELECT a.id
FROM `appointment` a
WHERE (a.user_id = 1 AND a.doctor_id = 13 AND a.appointment_date >= CURDATE())
   OR a.order_no LIKE 'DEMO-HIST-%';

DELETE r
FROM `doctor_review` r
JOIN `tmp_demo_del_appt` d ON d.id = r.appointment_id;

DELETE m
FROM `medical_record` m
JOIN `tmp_demo_del_appt` d ON d.id = m.appointment_id;

DELETE a
FROM `appointment` a
JOIN `tmp_demo_del_appt` d ON d.id = a.id;

DROP TEMPORARY TABLE IF EXISTS `tmp_demo_del_appt`;

DROP TEMPORARY TABLE IF EXISTS `tmp_demo_offset`;
CREATE TEMPORARY TABLE `tmp_demo_offset` (`off` INT PRIMARY KEY);
INSERT INTO `tmp_demo_offset` VALUES
(-13),(-12),(-11),(-10),(-9),(-8),(-7),(-6),(-5),(-4),(-3),(-2),(-1),
(0),(1),(2),(3),(4),(5),(6);

DROP TEMPORARY TABLE IF EXISTS `tmp_demo_period`;
CREATE TEMPORARY TABLE `tmp_demo_period` (`p` TINYINT PRIMARY KEY, `s` TIME, `e` TIME, `num` INT);
INSERT INTO `tmp_demo_period` VALUES
(1, '08:30:00', '12:00:00', 20),
(2, '13:30:00', '17:30:00', 20),
(3, '18:00:00', '21:30:00', 12);

INSERT IGNORE INTO `doctor_schedule`
(`doctor_id`, `work_date`, `period`, `start_time`, `end_time`, `total_num`, `remain_num`, `last_queue_no`, `status`)
SELECT 13, DATE_ADD(CURDATE(), INTERVAL o.off DAY), p.p, p.s, p.e, p.num, p.num, 0, 1
FROM `tmp_demo_offset` o
JOIN `tmp_demo_period` p
WHERE o.off BETWEEN 0 AND 6;

UPDATE `doctor_schedule`
SET `status` = 1
WHERE `doctor_id` = 13
  AND `work_date` BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 6 DAY);

DROP TEMPORARY TABLE IF EXISTS `tmp_missing_days`;
CREATE TEMPORARY TABLE `tmp_missing_days` (`d` DATE PRIMARY KEY);
INSERT INTO `tmp_missing_days` (`d`)
SELECT DATE_ADD(CURDATE(), INTERVAL o.off DAY)
FROM `tmp_demo_offset` o
WHERE o.off BETWEEN -13 AND 0
  AND NOT EXISTS (
    SELECT 1 FROM `doctor_schedule` s
    WHERE s.work_date = DATE_ADD(CURDATE(), INTERVAL o.off DAY)
      AND s.doctor_id <> 13
      AND s.status = 1
  );

INSERT IGNORE INTO `doctor_schedule`
(`doctor_id`, `work_date`, `period`, `start_time`, `end_time`, `total_num`, `remain_num`, `last_queue_no`, `status`)
SELECT d.id, md.d, 1, '08:30:00', '12:00:00', 20, 20, 0, 1
FROM `tmp_missing_days` md
JOIN `doctor` d ON d.status = 1 AND d.deleted = 0 AND d.id IN (1, 2, 3, 5, 6, 7, 11, 13);

DROP TEMPORARY TABLE IF EXISTS `tmp_missing_days`;
DROP TEMPORARY TABLE IF EXISTS `tmp_demo_offset`;
DROP TEMPORARY TABLE IF EXISTS `tmp_demo_period`;

DROP TEMPORARY TABLE IF EXISTS `tmp_demo_userpet`;
CREATE TEMPORARY TABLE `tmp_demo_userpet` (
  `rn` INT PRIMARY KEY AUTO_INCREMENT,
  `user_id` BIGINT NOT NULL,
  `pet_id` BIGINT NOT NULL
);
INSERT INTO `tmp_demo_userpet` (`user_id`, `pet_id`)
SELECT p.user_id, p.id
FROM `pet` p
JOIN `sys_user` u ON u.id = p.user_id AND u.deleted = 0 AND u.status = 1
WHERE p.deleted = 0 AND p.user_id <> 1
ORDER BY p.user_id, p.id;

SET @demo_upc = (SELECT COUNT(*) FROM `tmp_demo_userpet`);

DROP TEMPORARY TABLE IF EXISTS `tmp_demo_candidates`;
CREATE TEMPORARY TABLE `tmp_demo_candidates` (
  `seq` INT PRIMARY KEY AUTO_INCREMENT,
  `schedule_id` BIGINT NOT NULL,
  `doctor_id` BIGINT NOT NULL,
  `department_id` BIGINT NOT NULL,
  `work_date` DATE NOT NULL,
  `period` TINYINT NOT NULL,
  `start_time` TIME NOT NULL,
  `end_time` TIME NOT NULL,
  `fee` DECIMAL(10,2) NOT NULL,
  `is_today` TINYINT NOT NULL
);

INSERT INTO `tmp_demo_candidates`
(`schedule_id`, `doctor_id`, `department_id`, `work_date`, `period`, `start_time`, `end_time`, `fee`, `is_today`)
SELECT ranked.schedule_id, ranked.doctor_id, ranked.department_id,
       ranked.work_date, ranked.period, ranked.start_time, ranked.end_time, ranked.fee, 0
FROM (
  SELECT s.id AS schedule_id, s.doctor_id, d.department_id,
         s.work_date, s.period, s.start_time, s.end_time, d.consultation_fee AS fee,
         ROW_NUMBER() OVER (
           PARTITION BY s.work_date
           ORDER BY ((s.doctor_id * 7 + DATEDIFF(CURDATE(), s.work_date) * 5) % 13), s.period, s.id
         ) AS day_rn,
         (CASE (DATEDIFF(CURDATE(), s.work_date) % 5)
            WHEN 0 THEN 5
            WHEN 1 THEN 4
            WHEN 2 THEN 3
            WHEN 3 THEN 4
            ELSE 2
          END) AS day_quota
  FROM `doctor_schedule` s
  JOIN `doctor` d ON d.id = s.doctor_id AND d.status = 1 AND d.deleted = 0
  WHERE s.status = 1
    AND s.work_date BETWEEN DATE_SUB(CURDATE(), INTERVAL 13 DAY) AND DATE_SUB(CURDATE(), INTERVAL 1 DAY)
    AND s.period = (
      SELECT MIN(s2.period)
      FROM `doctor_schedule` s2
      WHERE s2.doctor_id = s.doctor_id AND s2.work_date = s.work_date AND s2.status = 1
    )
) ranked
WHERE ranked.day_rn <= ranked.day_quota
ORDER BY ranked.work_date, ranked.day_rn;

INSERT INTO `tmp_demo_candidates`
(`schedule_id`, `doctor_id`, `department_id`, `work_date`, `period`, `start_time`, `end_time`, `fee`, `is_today`)
SELECT s.id, s.doctor_id, d.department_id,
       s.work_date, s.period, s.start_time, s.end_time, d.consultation_fee, 1
FROM `doctor_schedule` s
JOIN `doctor` d ON d.id = s.doctor_id AND d.status = 1 AND d.deleted = 0
WHERE s.status = 1
  AND s.work_date = CURDATE()
  AND s.doctor_id <> 13
  AND s.period = (
    SELECT MIN(s2.period)
    FROM `doctor_schedule` s2
    WHERE s2.doctor_id = s.doctor_id AND s2.work_date = s.work_date AND s2.status = 1
  )
ORDER BY s.doctor_id
LIMIT 4;

DROP TEMPORARY TABLE IF EXISTS `tmp_demo_base_qno`;
CREATE TEMPORARY TABLE `tmp_demo_base_qno` (
  `schedule_id` BIGINT PRIMARY KEY,
  `max_no` INT NOT NULL
);
INSERT INTO `tmp_demo_base_qno` (`schedule_id`, `max_no`)
SELECT `schedule_id`, IFNULL(MAX(`queue_no`), 0)
FROM `appointment`
WHERE `schedule_id` IS NOT NULL AND `queue_no` IS NOT NULL
GROUP BY `schedule_id`;

SET @today_min_seq = (SELECT MIN(`seq`) FROM `tmp_demo_candidates` WHERE `is_today` = 1);

INSERT INTO `appointment`
(`order_no`, `idem_key`, `user_id`, `pet_id`, `doctor_id`, `department_id`, `schedule_id`,
 `consult_type`, `appointment_date`, `period`, `start_time`, `end_time`, `queue_no`,
 `symptom`, `amount`, `pay_status`, `pay_time`, `pay_type`, `status`, `accept_time`,
 `finish_time`, `cancel_reason`, `cancel_time`, `cancel_by`, `is_reviewed`, `create_time`, `deleted`)
SELECT
  CONCAT('DEMO-HIST-', LPAD(c.seq, 2, '0')),
  NULL,
  up.user_id,
  up.pet_id,
  c.doctor_id,
  c.department_id,
  c.schedule_id,
  2,
  c.work_date,
  c.period,
  c.start_time,
  c.end_time,
  CASE
    WHEN c.is_today = 0 AND (c.seq % 13) = 0 THEN NULL
    ELSE IFNULL(bq.max_no, 0) + 1
  END,
  ELT(1 + (c.seq % 6),
      '精神略差、食欲下降两天，到院做基础血常规与体格检查。',
      '耳道轻微瘙痒并伴少量皮屑，到院复查皮肤与耳道情况。',
      '按计划到院接种年度加强疫苗并进行体内外驱虫评估。',
      '牙龈轻度红肿伴口臭，预约口腔检查与洁治评估。',
      '后肢偶有跛行，到院做关节触诊与影像复查。',
      '定期体检复查腹部超声与生化指标。'),
  c.fee,
  CASE
    WHEN c.is_today = 0 AND (c.seq % 13) = 0 THEN 0
    ELSE 1
  END,
  CASE
    WHEN c.is_today = 0 AND (c.seq % 13) = 0 THEN NULL
    ELSE CONCAT(c.work_date, ' 08:15:00')
  END,
  CASE
    WHEN c.is_today = 0 AND (c.seq % 13) = 0 THEN NULL
    ELSE ELT(1 + (c.seq % 3), 'WECHAT', 'ALIPAY', 'MOCK')
  END,
  CASE
    WHEN c.is_today = 1 THEN
      CASE (c.seq - @today_min_seq)
        WHEN 0 THEN 2
        WHEN 1 THEN 2
        WHEN 2 THEN 1
        ELSE 0
      END
    WHEN (c.seq % 13) = 0 THEN 3
    WHEN (c.seq % 17) = 0 THEN 4
    ELSE 2
  END,
  CASE
    WHEN c.is_today = 1 AND (c.seq - @today_min_seq) >= 3 THEN NULL
    WHEN c.is_today = 0 AND ((c.seq % 13) = 0 OR (c.seq % 17) = 0) THEN NULL
    ELSE CONCAT(c.work_date, ' 09:05:00')
  END,
  CASE
    WHEN c.is_today = 1 AND (c.seq - @today_min_seq) >= 2 THEN NULL
    WHEN c.is_today = 0 AND ((c.seq % 13) = 0 OR (c.seq % 17) = 0) THEN NULL
    ELSE CONCAT(c.work_date, ' 09:40:00')
  END,
  CASE WHEN c.is_today = 0 AND (c.seq % 13) = 0 THEN '行程调整，改约下周' ELSE NULL END,
  CASE WHEN c.is_today = 0 AND (c.seq % 13) = 0 THEN CONCAT(c.work_date, ' 08:25:00') ELSE NULL END,
  CASE WHEN c.is_today = 0 AND (c.seq % 13) = 0 THEN 'USER' ELSE NULL END,
  0,
  CONCAT(DATE_SUB(c.work_date, INTERVAL 1 DAY), ' 20:10:00'),
  0
FROM `tmp_demo_candidates` c
JOIN `tmp_demo_userpet` up ON up.rn = 1 + ((c.seq * 3) % @demo_upc)
LEFT JOIN `tmp_demo_base_qno` bq ON bq.schedule_id = c.schedule_id;

DROP TEMPORARY TABLE IF EXISTS `tmp_demo_base_qno`;
DROP TEMPORARY TABLE IF EXISTS `tmp_demo_candidates`;
DROP TEMPORARY TABLE IF EXISTS `tmp_demo_userpet`;

UPDATE `doctor_schedule` s
SET s.remain_num = GREATEST(0, s.total_num - (
  SELECT COUNT(*)
  FROM `appointment` a
  WHERE a.schedule_id = s.id AND a.deleted = 0 AND a.status <> 3
));

UPDATE `doctor_schedule` s
LEFT JOIN (
  SELECT `schedule_id`, MAX(`queue_no`) AS max_no
  FROM `appointment`
  WHERE `queue_no` IS NOT NULL
  GROUP BY `schedule_id`
) h ON h.schedule_id = s.id
SET s.last_queue_no = IFNULL(h.max_no, 0);

UPDATE `doctor` d
SET d.appointment_count = (
  SELECT COUNT(*)
  FROM `appointment` a
  WHERE a.doctor_id = d.id AND a.deleted = 0 AND a.status = 2
);

SELECT 'actors' AS check_item,
       (SELECT COUNT(*) FROM `sys_user` WHERE `id` = 1 AND `username` = 'zhangsan' AND `status` = 1 AND `deleted` = 0) AS owner_ok,
       (SELECT COUNT(*) FROM `pet` WHERE `id` = 11 AND `user_id` = 1 AND `deleted` = 0) AS pet_ok,
       (SELECT COUNT(*) FROM `doctor` WHERE `id` = 13 AND `status` = 1 AND `deleted` = 0) AS doc13_ok,
       (SELECT COUNT(*) FROM `admin_user` WHERE `username` IN ('admin', 'doctor13') AND `status` = 1 AND `deleted` = 0) AS staff_ok;

SELECT 'clean_slate' AS check_item,
       (SELECT COUNT(*) FROM `consult_session` WHERE `user_id` = 1 AND `doctor_id` = 13) AS doc13_sessions,
       (SELECT COUNT(*) FROM `appointment` WHERE `user_id` = 1 AND `doctor_id` = 13 AND `appointment_date` >= CURDATE() AND `deleted` = 0) AS doc13_today_future_appts,
       (SELECT COUNT(*) FROM `appointment` WHERE `doctor_id` = 13 AND `appointment_date` = CURDATE() AND `deleted` = 0) AS doc13_today_all_appts;

SELECT 'doc13_today_slots' AS check_item,
       `period`, `start_time`, `end_time`, `total_num`, `remain_num`, `last_queue_no`, `status`
FROM `doctor_schedule`
WHERE `doctor_id` = 13 AND `work_date` = CURDATE()
ORDER BY `period`;

SELECT 'invariants' AS check_item,
       (SELECT COUNT(*) FROM `doctor_schedule` s
        WHERE s.remain_num <> s.total_num - (SELECT COUNT(*) FROM `appointment` a WHERE a.schedule_id = s.id AND a.deleted = 0 AND a.status <> 3)) AS remain_mismatch,
       (SELECT COUNT(*) FROM `doctor_schedule` WHERE `remain_num` < 0 OR `remain_num` > `total_num`) AS remain_oob,
       (SELECT COUNT(*) FROM `doctor_schedule` s
        WHERE s.last_queue_no < IFNULL((SELECT MAX(a.queue_no) FROM `appointment` a WHERE a.schedule_id = s.id), 0)) AS qno_lag;

SELECT 'dashboard_14d' AS check_item,
       (SELECT COUNT(*) FROM `appointment` WHERE `order_no` LIKE 'DEMO-HIST-%' AND `deleted` = 0) AS demo_hist_rows,
       (SELECT COUNT(DISTINCT `appointment_date`) FROM `appointment` WHERE `deleted` = 0 AND `appointment_date` BETWEEN DATE_SUB(CURDATE(), INTERVAL 14 DAY) AND CURDATE()) AS trend_days,
       (SELECT COUNT(DISTINCT `department_id`) FROM `appointment` WHERE `deleted` = 0 AND `status` <> 3 AND `appointment_date` BETWEEN DATE_SUB(CURDATE(), INTERVAL 14 DAY) AND CURDATE()) AS dept_bars,
       (SELECT COUNT(DISTINCT `doctor_id`) FROM `appointment` WHERE `deleted` = 0 AND `status` = 2 AND `appointment_date` BETWEEN DATE_SUB(CURDATE(), INTERVAL 14 DAY) AND CURDATE()) AS ranked_doctors,
       (SELECT COUNT(*) FROM `appointment` WHERE `deleted` = 0 AND `appointment_date` = CURDATE()) AS today_orders;
