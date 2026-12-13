-- Existing rows belong to the original site. Run once, before V5 B/C/D, with writes paused.
CREATE TABLE demo_workspace (
 id BIGINT PRIMARY KEY AUTO_INCREMENT,
 key_hash BINARY(32) UNIQUE,
 state VARCHAR(16) NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 last_active_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at DATETIME NOT NULL,
 INDEX idx_demo_reap(state,expires_at,last_active_at)
);
INSERT INTO demo_workspace(id,state,expires_at) VALUES(1,'LEGACY','9999-12-31');
CREATE TABLE clinic (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, workspace_id BIGINT NOT NULL,
 name VARCHAR(64) NOT NULL, area VARCHAR(48) NOT NULL, address VARCHAR(180) NOT NULL,
 latitude DECIMAL(9,6) NOT NULL, longitude DECIMAL(9,6) NOT NULL, phone VARCHAR(24) NOT NULL,
 status TINYINT NOT NULL DEFAULT 1, UNIQUE KEY uk_clinic(workspace_id,name)
);
CREATE TABLE service_item (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, workspace_id BIGINT NOT NULL, name VARCHAR(48) NOT NULL,
 status TINYINT NOT NULL DEFAULT 1, UNIQUE KEY uk_item(workspace_id,name)
);
CREATE TABLE clinic_service_item (
 workspace_id BIGINT NOT NULL, clinic_id BIGINT NOT NULL, service_item_id BIGINT NOT NULL,
 PRIMARY KEY(workspace_id,clinic_id,service_item_id)
);
INSERT INTO clinic VALUES(1,1,'旗舰总院','中心区','示例地址 · 中心路 1 号',31.2304,121.4737,'演示专用',1);
INSERT INTO service_item(workspace_id,name) VALUES(1,'基础门诊'),(1,'影像检查'),(1,'检验'),(1,'疫苗');
INSERT INTO clinic_service_item SELECT 1,1,id FROM service_item WHERE workspace_id=1;

ALTER TABLE sys_user ADD workspace_id BIGINT NOT NULL DEFAULT 1, ADD INDEX idx_scope(workspace_id,id);
ALTER TABLE pet ADD workspace_id BIGINT NOT NULL DEFAULT 1, ADD INDEX idx_scope(workspace_id,id);
ALTER TABLE department ADD workspace_id BIGINT NOT NULL DEFAULT 1, ADD INDEX idx_scope(workspace_id,id);
ALTER TABLE doctor ADD workspace_id BIGINT NOT NULL DEFAULT 1, ADD clinic_id BIGINT NOT NULL DEFAULT 1, ADD INDEX idx_scope(workspace_id,clinic_id,id);
ALTER TABLE admin_user ADD workspace_id BIGINT NOT NULL DEFAULT 1, ADD clinic_id BIGINT NULL, ADD INDEX idx_scope(workspace_id,clinic_id,id);
ALTER TABLE doctor_schedule ADD workspace_id BIGINT NOT NULL DEFAULT 1, ADD clinic_id BIGINT NOT NULL DEFAULT 1, ADD INDEX idx_scope(workspace_id,clinic_id,id);
ALTER TABLE appointment ADD workspace_id BIGINT NOT NULL DEFAULT 1, ADD clinic_id BIGINT NOT NULL DEFAULT 1, ADD INDEX idx_scope(workspace_id,clinic_id,id);
ALTER TABLE consult_session ADD workspace_id BIGINT NOT NULL DEFAULT 1, ADD clinic_id BIGINT NOT NULL DEFAULT 1, ADD INDEX idx_scope(workspace_id,clinic_id,id);
ALTER TABLE consult_message ADD workspace_id BIGINT NOT NULL DEFAULT 1, ADD clinic_id BIGINT NOT NULL DEFAULT 1, ADD INDEX idx_scope(workspace_id,id);
ALTER TABLE medical_record ADD workspace_id BIGINT NOT NULL DEFAULT 1, ADD clinic_id BIGINT NOT NULL DEFAULT 1, ADD INDEX idx_scope(workspace_id,clinic_id,id);
ALTER TABLE doctor_review ADD workspace_id BIGINT NOT NULL DEFAULT 1, ADD clinic_id BIGINT NOT NULL DEFAULT 1, ADD INDEX idx_scope(workspace_id,clinic_id,id);
ALTER TABLE notice ADD workspace_id BIGINT NOT NULL DEFAULT 1, ADD clinic_id BIGINT NOT NULL DEFAULT 1, ADD INDEX idx_scope(workspace_id,clinic_id,id);
ALTER TABLE sys_user DROP INDEX uk_username, DROP INDEX uk_active_phone,
  ADD UNIQUE KEY uk_username(workspace_id, username), ADD UNIQUE KEY uk_active_phone(workspace_id,active_phone);
ALTER TABLE admin_user DROP INDEX uk_username, ADD UNIQUE KEY uk_username(workspace_id,username);
UPDATE admin_user SET clinic_id=1 WHERE doctor_id IS NOT NULL;
ALTER TABLE department DROP INDEX uk_code, ADD UNIQUE KEY uk_code(workspace_id,code);
ALTER TABLE appointment ADD pet_name_snapshot VARCHAR(50), ADD address_snapshot VARCHAR(180),
 ADD condition_version VARCHAR(64), ADD INDEX idx_pet_visit(workspace_id,pet_id,appointment_date,status);
UPDATE appointment a JOIN pet p ON p.id=a.pet_id SET a.pet_name_snapshot=p.name;
UPDATE appointment a JOIN clinic c ON c.id=a.clinic_id AND c.workspace_id=a.workspace_id
SET a.address_snapshot=c.address;
ALTER TABLE consult_session ADD INDEX idx_pet_chat(workspace_id,pet_id,status);

CREATE TABLE clinical_access_grant (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, workspace_id BIGINT NOT NULL, clinic_id BIGINT NOT NULL,
 user_id BIGINT NOT NULL, pet_id BIGINT NOT NULL, doctor_id BIGINT NOT NULL,
 appointment_id BIGINT, consult_session_id BIGINT,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, revoked_at DATETIME,
 UNIQUE KEY uk_grant_visit(appointment_id), UNIQUE KEY uk_grant_chat(consult_session_id),
 INDEX idx_grants(workspace_id,user_id,pet_id),
 CHECK ((appointment_id IS NULL) <> (consult_session_id IS NULL))
);
CREATE TABLE clinical_access_log (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, workspace_id BIGINT NOT NULL, grant_id BIGINT NOT NULL,
 doctor_id BIGINT NOT NULL, pet_id BIGINT NOT NULL, accessed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_grant_log(workspace_id,grant_id)
);
ALTER TABLE medical_record ADD pet_name_snapshot VARCHAR(50);
UPDATE medical_record r JOIN appointment a ON a.id=r.appointment_id SET r.pet_name_snapshot=a.pet_name_snapshot;
