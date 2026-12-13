-- 在 V5 空间与院区迁移后执行一次。支付与报到时间沿用业务库 Asia/Shanghai 时区。
ALTER TABLE doctor_schedule
    ADD booking_cutoff DATETIME NULL,
    ADD checkin_open_at DATETIME NULL,
    ADD checkin_deadline DATETIME NULL,
    ADD clinic_cancelled_at DATETIME NULL;
UPDATE doctor_schedule SET booking_cutoff = TIMESTAMP(work_date,end_time) - INTERVAL 60 MINUTE,
    checkin_open_at = TIMESTAMP(work_date,start_time) - INTERVAL 30 MINUTE,
    checkin_deadline = TIMESTAMP(work_date,end_time) - INTERVAL 20 MINUTE;

ALTER TABLE appointment
    ADD service_item_id BIGINT NULL,
    ADD booking_cutoff DATETIME NULL,
    ADD checkin_open_at DATETIME NULL,
    ADD checkin_deadline DATETIME NULL,
    ADD checked_in_at DATETIME NULL,
    ADD expires_at DATETIME NULL,
    ADD payment_state VARCHAR(20) NULL,
    ADD settled_pay_no VARCHAR(48) NULL,
    ADD refund_status VARCHAR(20) NULL,
    ADD KEY idx_expiration (status,pay_status,deleted,expires_at);
UPDATE appointment SET booking_cutoff = TIMESTAMP(appointment_date,end_time) - INTERVAL 60 MINUTE,
    checkin_open_at = TIMESTAMP(appointment_date,start_time) - INTERVAL 30 MINUTE,
    checkin_deadline = TIMESTAMP(appointment_date,end_time) - INTERVAL 20 MINUTE,
    expires_at = create_time + INTERVAL 30 MINUTE,
    pay_type = IF(pay_status IN (1,2), 'LEGACY_MOCK', pay_type),
    payment_state = CASE WHEN pay_status IN (1,2) THEN 'LEGACY_MOCK'
                         WHEN status=0 THEN 'UNPAID' ELSE 'CLOSED' END,
    refund_status = IF(pay_status = 2, 'LEGACY_MOCK', NULL);

CREATE TABLE payment_order (
    pay_no VARCHAR(48) NOT NULL PRIMARY KEY,
    workspace_id BIGINT NOT NULL DEFAULT 1, clinic_id BIGINT NULL,
    appointment_id BIGINT NOT NULL, user_id BIGINT NOT NULL,
    amount DECIMAL(12,2) NOT NULL, channel VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL, channel_trade_no VARCHAR(96) NULL,
    expires_at DATETIME NOT NULL, paid_at DATETIME(3) NULL,
    checkout_url VARCHAR(1024) NULL, next_check_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_attempt(workspace_id,appointment_id,channel),
    UNIQUE KEY uk_channel_trade(channel,channel_trade_no),
    KEY idx_check(next_check_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE refund_order (
    refund_no VARCHAR(48) NOT NULL PRIMARY KEY,
    workspace_id BIGINT NOT NULL DEFAULT 1, clinic_id BIGINT NULL,
    pay_no VARCHAR(48) NOT NULL, appointment_id BIGINT NOT NULL,
    amount DECIMAL(12,2) NOT NULL, status VARCHAR(20) NOT NULL,
    reason VARCHAR(255) NOT NULL, attempts INT NOT NULL DEFAULT 0,
    next_check_at DATETIME NULL, completed_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_refund_payment(pay_no), KEY idx_check(next_check_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE appointment_action_log (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    workspace_id BIGINT NOT NULL DEFAULT 1, clinic_id BIGINT NULL,
    appointment_id BIGINT NOT NULL, actor_id BIGINT NULL, action_name VARCHAR(48) NOT NULL,
    reason VARCHAR(255) NULL, refund_no VARCHAR(48) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_appointment(workspace_id,appointment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE outbox_event (
    event_id VARCHAR(80) PRIMARY KEY,
    workspace_id BIGINT NOT NULL DEFAULT 1, clinic_id BIGINT NULL,
    event_type VARCHAR(32) NOT NULL, aggregate_no VARCHAR(48) NOT NULL,
    ready_at DATETIME(3) NOT NULL, sent_at DATETIME NULL, attempts INT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_ready(sent_at,ready_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE mq_consumed_event (
    event_id VARCHAR(80) PRIMARY KEY,
    workspace_id BIGINT NOT NULL DEFAULT 1, clinic_id BIGINT NULL,
    consumed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE dead_letter_event (
    event_id VARCHAR(80) PRIMARY KEY,
    workspace_id BIGINT NOT NULL DEFAULT 1, clinic_id BIGINT NULL,
    reason VARCHAR(255) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
