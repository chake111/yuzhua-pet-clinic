-- Run on a read-only copy after migration and before admitting traffic.
-- Empty result means every check passed. No patient data leaves the database.
SELECT issue, n FROM (
  SELECT 'appointment_scope' issue, COUNT(*) n FROM appointment a
    LEFT JOIN pet p ON p.id=a.pet_id AND p.workspace_id=a.workspace_id AND p.user_id=a.user_id
    LEFT JOIN doctor d ON d.id=a.doctor_id AND d.workspace_id=a.workspace_id AND d.clinic_id=a.clinic_id
    LEFT JOIN clinic c ON c.id=a.clinic_id AND c.workspace_id=a.workspace_id
    WHERE p.id IS NULL OR d.id IS NULL OR c.id IS NULL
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
