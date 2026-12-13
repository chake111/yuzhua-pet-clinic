package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.security.LoginUser;
import com.yuzhua.service.ObjectFileService.StoredFile;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.Objects;

@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "yuzhua.storage.enabled", havingValue = "true")
class FileVisibility {
    private final JdbcTemplate db;
    private final ObjectProvider<FileGrantPolicy> grants;

    @Nullable Long targetClinic(StoredFile file, long target, @Nullable Long clinic) {
        String sql = switch (file.purpose()) {
            case "DOCTOR" -> "SELECT clinic_id FROM doctor WHERE workspace_id=? AND id=?";
            case "NOTICE" -> "SELECT clinic_id FROM notice WHERE workspace_id=? AND id=?";
            case "BOOKING" -> "SELECT clinic_id FROM appointment WHERE workspace_id=? AND id=?";
            case "RECORD" -> "SELECT clinic_id FROM medical_record WHERE workspace_id=? AND id=?";
            case "REVIEW" -> "SELECT clinic_id FROM doctor_review WHERE workspace_id=? AND id=?";
            case "CONSULT" -> "SELECT clinic_id FROM consult_session WHERE workspace_id=? AND id=?";
            case "MESSAGE" -> """
                    SELECT s.clinic_id FROM consult_message m
                    JOIN consult_session s ON s.id=m.session_id AND s.workspace_id=m.workspace_id
                    WHERE m.workspace_id=? AND m.id=?
                    """;
            default -> "";
        };
        if (sql.isBlank()) return clinic == null ? file.clinic() : clinic;
        Long actual = db.queryForObject(sql, Long.class, file.workspace(), target);
        if (clinic != null && !clinic.equals(actual)) throw BizException.forbidden("图片院区不匹配");
        return actual;
    }

    boolean readable(StoredFile file, @Nullable LoginUser viewer) {
        if (viewer != null && viewer.getWorkspaceId() != file.workspace()) return false;
        return switch (file.purpose()) {
            case "DOCTOR" -> exposed(file, viewer, """
                    SELECT status FROM doctor WHERE workspace_id=? AND id=? AND avatar=? AND deleted=0
                    """);
            case "NOTICE" -> exposed(file, viewer, """
                    SELECT status FROM notice WHERE workspace_id=? AND id=? AND cover=? AND deleted=0
                    """);
            case "REVIEW" -> exposed(file, viewer, """
                    SELECT status FROM doctor_review WHERE workspace_id=? AND id=?
                    AND FIND_IN_SET(?,images)>0 AND deleted=0
                    """);
            case "PROFILE" -> profile(file, viewer);
            case "PET", "BOOKING", "RECORD", "CONSULT", "MESSAGE" -> clinical(file, viewer);
            default -> false;
        };
    }

    private boolean exposed(StoredFile file, @Nullable LoginUser viewer, String sql) {
        return db.query(sql, (rs, row) -> rs.getInt("status"), file.workspace(), file.target(), file.reference())
                .stream().anyMatch(status -> status == 1 || admin(file, viewer) || file.ownedBy(viewer));
    }

    private boolean profile(StoredFile file, @Nullable LoginUser viewer) {
        Long count = db.queryForObject("""
                SELECT COUNT(*) FROM sys_user u WHERE u.workspace_id=? AND u.id=? AND u.avatar=?
                AND u.deleted=0 AND u.status=1 AND (? OR EXISTS (
                 SELECT 1 FROM doctor_review r WHERE r.workspace_id=u.workspace_id AND r.user_id=u.id
                 AND r.status=1 AND r.deleted=0 AND r.is_anonymous=0))
                """, Long.class, file.workspace(), file.target(), file.reference(), file.ownedBy(viewer) || admin(file, viewer));
        return count != null && count > 0;
    }

    private boolean clinical(StoredFile file, @Nullable LoginUser viewer) {
        if (viewer == null || viewer.isClinicAdmin()) return false;
        String query = switch (file.purpose()) {
            case "PET" -> """
                    SELECT user_id,id AS pet_id,NULL AS doctor_id,0 AS hidden FROM pet
                    WHERE workspace_id=? AND id=? AND avatar=? AND deleted=0
                    """;
            case "BOOKING" -> """
                    SELECT user_id,pet_id,doctor_id,0 AS hidden FROM appointment
                    WHERE workspace_id=? AND id=? AND FIND_IN_SET(?,images)>0 AND deleted=0
                    """;
            case "RECORD" -> """
                    SELECT user_id,pet_id,doctor_id,0 AS hidden FROM medical_record
                    WHERE workspace_id=? AND id=? AND FIND_IN_SET(?,images)>0 AND deleted=0
                    """;
            case "CONSULT" -> """
                    SELECT user_id,pet_id,doctor_id,moderate_status AS hidden FROM consult_session
                    WHERE workspace_id=? AND id=? AND FIND_IN_SET(?,images)>0
                    """;
            case "MESSAGE" -> """
                    SELECT s.user_id,s.pet_id,s.doctor_id,(s.moderate_status<>0 OR m.hidden<>0) AS hidden
                    FROM consult_message m
                    JOIN consult_session s ON s.id=m.session_id AND s.workspace_id=m.workspace_id
                    WHERE m.workspace_id=? AND m.id=? AND m.msg_type='IMAGE' AND m.content=?
                    """;
            default -> throw BizException.notFound("图片");
        };
        var targets = db.query(query, (rs, index) -> new ClinicalTarget(rs.getLong("user_id"),
                        rs.getLong("pet_id"), rs.getObject("doctor_id", Long.class), rs.getBoolean("hidden")),
                file.workspace(), file.target(), file.reference());
        return targets.stream().anyMatch(target -> mayRead(file, viewer, target));
    }

    private boolean mayRead(StoredFile file, LoginUser viewer, ClinicalTarget target) {
        if (admin(file, viewer)) return true;
        if (target.hidden()) return false;
        if (viewer.isClient()) return Objects.equals(viewer.getId(), target.user());
        Long doctor = viewer.getDoctorId();
        if (!viewer.isDoctor() || doctor == null) return false;
        return mayDoctorRead(file, viewer, target, doctor);
    }

    private boolean mayDoctorRead(StoredFile file, LoginUser viewer, ClinicalTarget target, Long doctor) {
        if ("CONSULT".equals(file.purpose()) || "MESSAGE".equals(file.purpose())) {
            return doctor.equals(target.doctor()) && Objects.equals(file.clinic(), viewer.getClinicId());
        }
        boolean sameClinic = viewer.getClinicId() != null && Objects.equals(file.clinic(), viewer.getClinicId());
        if ("BOOKING".equals(file.purpose())) return sameClinic && doctor.equals(target.doctor());
        if (sameClinic && doctor.equals(target.doctor())) return true;
        if ((sameClinic || "PET".equals(file.purpose())) && treating(file, viewer, target)) return true;
        FileGrantPolicy policy = grants.getIfAvailable();
        return policy != null && policy.canReadHistory(doctor, target.pet());
    }

    private boolean treating(StoredFile file, LoginUser doctor, ClinicalTarget target) {
        var source = db.queryForList("""
                SELECT id FROM appointment WHERE workspace_id=? AND clinic_id=? AND doctor_id=? AND pet_id=?
                AND user_id=? AND status=1 AND pay_status=1 AND deleted=0 AND checked_in_at IS NOT NULL
                AND NOW()>=accept_time AND NOW()<accept_time+INTERVAL 24 HOUR
                UNION ALL
                SELECT id FROM consult_session WHERE workspace_id=? AND clinic_id=? AND doctor_id=? AND pet_id=?
                AND user_id=? AND status=1 AND moderate_status=0 AND NOW()>=start_time
                AND NOW()<start_time+INTERVAL 24 HOUR LIMIT 1
                """, Long.class, file.workspace(), doctor.getClinicId(), doctor.getDoctorId(), target.pet(), target.user(),
                file.workspace(), doctor.getClinicId(), doctor.getDoctorId(), target.pet(), target.user());
        return !source.isEmpty();
    }

    private static boolean admin(StoredFile file, @Nullable LoginUser user) {
        return user != null && user.isAdmin() && (user.isPlatformAdmin()
                || Objects.equals(file.clinic(), user.getClinicId()));
    }

    private record ClinicalTarget(long user, long pet, @Nullable Long doctor, boolean hidden) {}
}
