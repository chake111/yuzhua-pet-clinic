ALTER TABLE `doctor_schedule`
  ADD COLUMN `last_queue_no` INT NOT NULL DEFAULT 0
  COMMENT '已发放的最大排队序号，只增不减、取消不回收'
  AFTER `remain_num`;

UPDATE `doctor_schedule` s
LEFT JOIN (
    SELECT `schedule_id`, MAX(`queue_no`) AS max_no
    FROM `appointment`
    WHERE `queue_no` IS NOT NULL
    GROUP BY `schedule_id`
) a ON a.`schedule_id` = s.`id`
SET s.`last_queue_no` = IFNULL(a.max_no, 0);


SELECT s.`id`, s.`last_queue_no`, MAX(a.`queue_no`) AS historical_max
FROM `doctor_schedule` s
JOIN `appointment` a ON a.`schedule_id` = s.`id` AND a.`queue_no` IS NOT NULL
GROUP BY s.`id`, s.`last_queue_no`
HAVING s.`last_queue_no` < MAX(a.`queue_no`);

SELECT `id`, `last_queue_no` FROM `doctor_schedule` WHERE `last_queue_no` < 0;

SELECT `id`, `last_queue_no` FROM `doctor_schedule` s
WHERE s.`last_queue_no` <> 0
  AND NOT EXISTS (SELECT 1 FROM `appointment` a WHERE a.`schedule_id` = s.`id`);

SELECT a.`schedule_id`, a.`queue_no`, COUNT(*) AS copies,
       GROUP_CONCAT(a.`id` ORDER BY a.`id`)       AS appt_ids,
       GROUP_CONCAT(a.`status` ORDER BY a.`id`)   AS statuses,
       MAX(a.`deleted`)                           AS any_deleted
FROM `appointment` a
WHERE a.`queue_no` IS NOT NULL
GROUP BY a.`schedule_id`, a.`queue_no`
HAVING COUNT(*) > 1
ORDER BY a.`schedule_id`, a.`queue_no`;
