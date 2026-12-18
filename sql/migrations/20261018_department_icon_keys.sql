UPDATE `department`
SET `icon` = CASE `code`
  WHEN 'NK' THEN 'stethoscope'
  WHEN 'WK' THEN 'surgery'
  WHEN 'PF' THEN 'skin'
  WHEN 'YK' THEN 'eye'
  WHEN 'KQ' THEN 'tooth'
  WHEN 'YX' THEN 'imaging'
  WHEN 'YM' THEN 'vaccine'
  WHEN 'YY' THEN 'nutrition'
  WHEN 'JZ' THEN 'emergency'
  WHEN 'YC' THEN 'exotic'
  ELSE `icon`
END
WHERE `code` IN ('NK','WK','PF','YK','KQ','YX','YM','YY','JZ','YC')
  AND `icon` IS NOT NULL
  AND `icon` <> ''
  AND `icon` NOT LIKE '/%'
  AND `icon` NOT LIKE 'http%';
