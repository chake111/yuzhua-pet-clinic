ALTER TABLE `appointment`
  ADD COLUMN `idem_key` VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL
    COMMENT '下单幂等键，客户端生成；同用户同键只落一单' AFTER `order_no`,
  ADD UNIQUE KEY `uk_user_idem` (`user_id`, `idem_key`);


SELECT `user_id`, `idem_key`, COUNT(*) AS copies
FROM `appointment`
WHERE `idem_key` IS NOT NULL
GROUP BY `user_id`, `idem_key`
HAVING COUNT(*) > 1;

SELECT INDEX_NAME, COLUMN_NAME, SEQ_IN_INDEX
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'appointment'
  AND INDEX_NAME = 'uk_user_idem'
ORDER BY SEQ_IN_INDEX;
