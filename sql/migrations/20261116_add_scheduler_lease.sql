CREATE TABLE `scheduler_lease` (
  `name`         VARCHAR(64)  NOT NULL COMMENT '任务名',
  `holder`       VARCHAR(128) NOT NULL COMMENT '持有者：主机名/进程号/实例随机后缀',
  `locked_until` DATETIME(3)  NOT NULL COMMENT '租约到期时刻（数据库时钟）',
  `locked_at`    DATETIME(3)  NOT NULL COMMENT '获得或续租时刻（数据库时钟）',
  PRIMARY KEY (`name`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '定时任务多实例租约';

SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'scheduler_lease'
ORDER BY ORDINAL_POSITION;
