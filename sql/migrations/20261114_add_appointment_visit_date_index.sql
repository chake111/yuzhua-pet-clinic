ALTER TABLE `appointment`
  ADD INDEX `idx_visit_date` (`appointment_date`), ALGORITHM = INPLACE, LOCK = NONE;
