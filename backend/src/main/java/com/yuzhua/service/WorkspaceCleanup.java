package com.yuzhua.service;

import com.yuzhua.security.ClinicContext;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
public class WorkspaceCleanup {
    private static final List<String> TABLES = List.of(
            "clinical_access_log", "clinical_access_grant", "consult_referral", "consult_message", "consult_session",
            "appointment_action_log", "doctor_review", "medical_record", "refund_order", "payment_order", "appointment",
            "outbox_event", "mq_consumed_event", "dead_letter_event", "doctor_schedule", "admin_user", "doctor",
            "department", "notice", "pet", "sys_user", "clinic_service_item", "service_item", "clinic");
    private final JdbcTemplate db;
    private final AppointmentLedger ledger;
    private final AppointmentService appointments;
    private final ObjectProvider<FileCleanup> files;

    @Transactional
    public void reconcile(long id) {
        if (id <= 1 || db.queryForList("SELECT id FROM demo_workspace WHERE id=? AND state='CLOSING' FOR UPDATE",
                Long.class, id).isEmpty()) {
            return;
        }
        ClinicContext.set(id, null);
        try {
            var pending = db.queryForList("SELECT id FROM appointment WHERE workspace_id=? AND status IN (0,1) AND deleted=0 "
                    + "ORDER BY id FOR UPDATE", Long.class, id);
            for (Long order : pending) {
                if (order != null) {
                    appointments.terminateDemo(appointments.lockForWrite(order));
                }
            }
            if (ledger.hasOpenTransactions(id)) {
                return;
            }
            files.ifAvailable(service -> service.discardWorkspace(id));
            if (!db.queryForList("SELECT id FROM file_object WHERE workspace_id=? LIMIT 1", String.class, id).isEmpty()) {
                return;
            }
            for (String table : TABLES) {
                db.update("DELETE FROM " + table + " WHERE workspace_id=?", id);
            }
            db.update("DELETE FROM demo_workspace WHERE id=? AND state='CLOSING'", id);
        } finally {
            ClinicContext.clear();
        }
    }
}
