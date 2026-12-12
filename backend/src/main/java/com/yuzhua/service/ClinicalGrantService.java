package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.ConsultSession;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.UserContext;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class ClinicalGrantService implements FileGrantPolicy {
    public record Grant(long id, long petId, @Nullable Long appointmentId, @Nullable Long sessionId) {}
    private final JdbcTemplate db;
    private static final String ACTIVE = """
            FROM clinical_access_grant g
            LEFT JOIN appointment a ON a.workspace_id=g.workspace_id AND a.clinic_id=g.clinic_id
                AND a.id=g.appointment_id AND a.user_id=g.user_id AND a.pet_id=g.pet_id AND a.doctor_id=g.doctor_id
            LEFT JOIN consult_session s ON s.workspace_id=g.workspace_id AND s.clinic_id=g.clinic_id
                AND s.id=g.consult_session_id AND s.user_id=g.user_id AND s.pet_id=g.pet_id AND s.doctor_id=g.doctor_id
            WHERE g.workspace_id=? AND g.revoked_at IS NULL AND (
              (a.status=1 AND a.deleted=0 AND a.pay_status=1 AND a.checked_in_at IS NOT NULL
               AND NOW()>=a.accept_time AND NOW()<a.accept_time+INTERVAL 24 HOUR)
              OR (s.status=1 AND s.moderate_status=0 AND NOW()>=s.start_time
                  AND NOW()<s.start_time+INTERVAL 24 HOUR))
            """;

    void grant(Appointment order) {
        db.update("""
                INSERT INTO clinical_access_grant(workspace_id,clinic_id,user_id,pet_id,doctor_id,appointment_id)
                VALUES(?,?,?,?,?,?)
                """, ClinicContext.workspaceId(), order.getClinicId(), UserContext.requireId(), order.getPetId(),
                order.getDoctorId(), order.getId());
    }

    void grant(ConsultSession chat) {
        db.update("""
                INSERT INTO clinical_access_grant(workspace_id,clinic_id,user_id,pet_id,doctor_id,consult_session_id)
                VALUES(?,?,?,?,?,?)
                """, ClinicContext.workspaceId(), chat.getClinicId(), UserContext.requireId(), chat.getPetId(),
                chat.getDoctorId(), chat.getId());
    }

    public List<Grant> mine() {
        return db.query("""
                SELECT g.id,g.pet_id,g.appointment_id,g.consult_session_id FROM clinical_access_grant g
                LEFT JOIN appointment a ON a.workspace_id=g.workspace_id AND a.id=g.appointment_id
                LEFT JOIN consult_session s ON s.workspace_id=g.workspace_id AND s.id=g.consult_session_id
                WHERE g.workspace_id=? AND g.user_id=? AND g.revoked_at IS NULL AND (
                  (a.status IN (0,1) AND (a.accept_time IS NULL OR NOW()<a.accept_time+INTERVAL 24 HOUR))
                  OR (s.status IN (0,1) AND s.moderate_status=0
                      AND (s.start_time IS NULL OR NOW()<s.start_time+INTERVAL 24 HOUR)))
                ORDER BY g.id DESC
                """, (rs, i) -> new Grant(rs.getLong(1), rs.getLong(2), rs.getObject("appointment_id", Long.class),
                rs.getObject("consult_session_id", Long.class)), ClinicContext.workspaceId(), UserContext.requireId());
    }

    @Transactional
    public void revoke(long id) {
        if (db.update("UPDATE clinical_access_grant SET revoked_at=COALESCE(revoked_at,NOW()) "
                + "WHERE workspace_id=? AND user_id=? AND id=?", ClinicContext.workspaceId(), UserContext.requireId(), id) == 0) {
            throw BizException.notFound("授权记录");
        }
    }

    @Override
    @Transactional
    public boolean canReadHistory(long doctorId, long petId) {
        return audit(doctorId, petId, null, null);
    }

    boolean audit(long doctorId, long petId, @Nullable Long appointmentId, @Nullable Long sessionId) {
        if (!UserContext.require().isDoctor() || UserContext.requireDoctorId() != doctorId || ClinicContext.clinicId() == null) {
            return false;
        }
        long workspace = ClinicContext.workspaceId();
        var ids = db.queryForList("SELECT g.id " + ACTIVE + """
                 AND g.clinic_id=? AND g.doctor_id=? AND g.pet_id=?
                 AND (? IS NULL OR g.appointment_id=?) AND (? IS NULL OR g.consult_session_id=?)
                 ORDER BY g.id DESC LIMIT 1 FOR SHARE
                """, Long.class, workspace, ClinicContext.clinicId(), doctorId, petId, appointmentId, appointmentId,
                sessionId, sessionId);
        if (ids.isEmpty()) {
            return false;
        }
        db.update("INSERT INTO clinical_access_log(workspace_id,grant_id,doctor_id,pet_id) VALUES(?,?,?,?)",
                workspace, Objects.requireNonNull(ids.getFirst()), doctorId, petId);
        return true;
    }
}
