-- Run on a read-only copy after migration and before admitting traffic.
-- Empty result means every check passed. No patient data leaves the database.
SELECT issue, n FROM (
  SELECT 'appointment_scope' issue, COUNT(*) n FROM appointment a
    LEFT JOIN pet p ON p.id=a.pet_id AND p.workspace_id=a.workspace_id AND p.user_id=a.user_id
    LEFT JOIN doctor d ON d.id=a.doctor_id AND d.workspace_id=a.workspace_id AND d.clinic_id=a.clinic_id
    LEFT JOIN clinic c ON c.id=a.clinic_id AND c.workspace_id=a.workspace_id
    WHERE p.id IS NULL OR d.id IS NULL OR c.id IS NULL
  UNION ALL
  SELECT 'reception_scope', COUNT(*) FROM admin_user
    WHERE workspace_id=1 AND role='ADMIN' AND username='service01' AND clinic_id IS NULL AND deleted=0 AND status=1
  UNION ALL
  SELECT 'doctor_account_scope', COUNT(*) FROM admin_user u
    LEFT JOIN doctor d ON d.id=u.doctor_id AND d.workspace_id=u.workspace_id AND d.clinic_id=u.clinic_id
    WHERE u.role='DOCTOR' AND u.deleted=0 AND u.status=1 AND d.id IS NULL
  UNION ALL
  SELECT 'schedule_scope', COUNT(*) FROM doctor_schedule s
    LEFT JOIN doctor d ON d.id=s.doctor_id AND d.workspace_id=s.workspace_id AND d.clinic_id=s.clinic_id
    WHERE d.id IS NULL
  UNION ALL
  SELECT 'message_scope', COUNT(*) FROM consult_message m
    LEFT JOIN consult_session s ON s.id=m.session_id AND s.workspace_id=m.workspace_id AND s.clinic_id=m.clinic_id
    WHERE s.id IS NULL
  UNION ALL
  SELECT 'review_scope', COUNT(*) FROM doctor_review r
    LEFT JOIN appointment a ON a.id=r.appointment_id AND a.workspace_id=r.workspace_id AND a.clinic_id=r.clinic_id
    WHERE a.id IS NULL
  UNION ALL
  SELECT 'visit_snapshots', COUNT(*) FROM appointment
    WHERE workspace_id=1 AND (pet_name_snapshot IS NULL OR address_snapshot IS NULL
    OR booking_cutoff IS NULL OR checkin_deadline IS NULL OR expires_at IS NULL)
  UNION ALL
  SELECT 'record_scope', COUNT(*) FROM medical_record r
    LEFT JOIN appointment a ON a.id=r.appointment_id AND a.workspace_id=r.workspace_id
      AND a.clinic_id=r.clinic_id AND a.pet_id=r.pet_id
    WHERE a.id IS NULL OR r.pet_name_snapshot IS NULL
  UNION ALL
  SELECT 'consult_scope', COUNT(*) FROM consult_session s
    LEFT JOIN pet p ON p.id=s.pet_id AND p.user_id=s.user_id AND p.workspace_id=s.workspace_id
    LEFT JOIN doctor d ON d.id=s.doctor_id AND d.clinic_id=s.clinic_id AND d.workspace_id=s.workspace_id
    WHERE p.id IS NULL OR d.id IS NULL
  UNION ALL
  SELECT 'legacy_external_refund', COUNT(*) FROM appointment a
    JOIN refund_order r ON r.appointment_id=a.id AND r.workspace_id=a.workspace_id
    WHERE a.pay_type='LEGACY_MOCK'
  UNION ALL
  SELECT 'untracked_receipt', COUNT(*) FROM appointment
    WHERE pay_status IN (1,2) AND settled_pay_no IS NULL AND COALESCE(pay_type,'')<>'LEGACY_MOCK'
  UNION ALL
  SELECT 'inventory_range', COUNT(*) FROM doctor_schedule
    WHERE remain_num<0 OR remain_num>total_num
  UNION ALL
  SELECT 'payment_scope', COUNT(*) FROM payment_order p
    LEFT JOIN appointment a ON p.appointment_id=a.id AND p.user_id=a.user_id AND p.workspace_id=a.workspace_id
      AND p.clinic_id=a.clinic_id WHERE a.id IS NULL
  UNION ALL
  SELECT 'service_scope', COUNT(*) FROM clinic_service_item s
    LEFT JOIN clinic c ON s.clinic_id=c.id AND s.workspace_id=c.workspace_id
    LEFT JOIN service_item i ON s.service_item_id=i.id AND s.workspace_id=i.workspace_id
    WHERE c.id IS NULL OR i.id IS NULL
) checks WHERE n>0;
