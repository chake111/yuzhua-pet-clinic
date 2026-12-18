ALTER TABLE consult_message
  ADD COLUMN client_message_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN service_item_id BIGINT NULL,
  ADD UNIQUE KEY uk_consult_sender_message (workspace_id, session_id, sender_role, sender_id, client_message_id);

CREATE TABLE consult_referral (
  id BIGINT NOT NULL COMMENT '到院建议消息 ID',
  workspace_id BIGINT NOT NULL DEFAULT 1,
  clinic_id BIGINT NOT NULL COMMENT '来源问诊院区',
  session_id BIGINT NOT NULL,
  user_id BIGINT NOT NULL,
  pet_id BIGINT NOT NULL,
  service_item_id BIGINT NOT NULL,
  appointment_id BIGINT NULL,
  target_clinic_id BIGINT NULL,
  share_summary TINYINT NOT NULL DEFAULT 0,
  revoked_at DATETIME NULL,
  create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_consult_referral_booking (workspace_id, appointment_id),
  KEY idx_consult_referral_owner (workspace_id, user_id, pet_id),
  KEY idx_consult_referral_session (workspace_id, clinic_id, session_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
