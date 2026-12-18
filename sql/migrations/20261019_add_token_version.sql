ALTER TABLE `sys_user`
  ADD COLUMN `token_version` INT NOT NULL DEFAULT 1
    COMMENT '令牌版本，改密递增，旧令牌版本落后即失效' AFTER `status`;

ALTER TABLE `admin_user`
  ADD COLUMN `token_version` INT NOT NULL DEFAULT 1
    COMMENT '令牌版本，改密递增，旧令牌版本落后即失效' AFTER `status`;
