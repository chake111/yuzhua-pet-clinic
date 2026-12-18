USE `yuzhua`;
SET NAMES utf8mb4;

SELECT
    s.`id`                                    AS `schedule_id`,
    s.`total_num`                             AS `total_num`,
    s.`remain_num`                            AS `remain_num`,
    s.`last_queue_no`                         AS `last_queue_no`,
    COALESCE(a.`booked`, 0)                   AS `booked`,
    COALESCE(a.`distinct_queue`, 0)           AS `distinct_queue`,
    COALESCE(a.`min_queue`, 0)                AS `min_queue`,
    COALESCE(a.`max_queue`, 0)                AS `max_queue`,
    CASE
        WHEN s.`remain_num` >= 0
         AND COALESCE(a.`booked`, 0) + s.`remain_num` = s.`total_num`
         AND COALESCE(a.`distinct_queue`, 0) = COALESCE(a.`booked`, 0)
         AND COALESCE(a.`max_queue`, 0) = s.`last_queue_no`
        THEN 'PASS'
        ELSE 'FAIL'
    END                                       AS `verdict`
FROM `doctor_schedule` s
LEFT JOIN (
    SELECT
        `schedule_id`,
        COUNT(*)                  AS `booked`,
        COUNT(DISTINCT `queue_no`) AS `distinct_queue`,
        MIN(`queue_no`)           AS `min_queue`,
        MAX(`queue_no`)           AS `max_queue`
    FROM `appointment`
    WHERE `schedule_id` IN (9001, 9002)
      AND `status` <> 3
    GROUP BY `schedule_id`
) a ON a.`schedule_id` = s.`id`
WHERE s.`id` IN (9001, 9002)
ORDER BY s.`id`;
