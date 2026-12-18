UPDATE consult_session s
SET s.user_unread = (SELECT COUNT(*) FROM consult_message m
                     WHERE m.session_id = s.id AND m.hidden = 0 AND m.is_read = 0
                       AND m.sender_role = 'DOCTOR'),
    s.doctor_unread = (SELECT COUNT(*) FROM consult_message m
                       WHERE m.session_id = s.id AND m.hidden = 0 AND m.is_read = 0
                         AND m.sender_role = 'USER'),
    s.update_time = NOW();
