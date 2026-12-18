UPDATE doctor d SET appointment_count =
  (SELECT COUNT(*) FROM appointment a WHERE a.doctor_id = d.id AND a.deleted = 0 AND a.status = 2)
WHERE d.deleted = 0;
