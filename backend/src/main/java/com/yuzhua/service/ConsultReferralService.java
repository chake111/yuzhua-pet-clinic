package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.ConsultMessage;
import com.yuzhua.entity.ConsultSession;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.UserContext;
import com.yuzhua.vo.ReferralSummaryVo;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Objects;

/** 关联预约仅传递建议和用户明确选择的小结，同一建议只允许有一笔未取消的挂号。 */
@Service
@RequiredArgsConstructor
public class ConsultReferralService {
    private final JdbcTemplate jdbc;

    boolean reachable(@Nullable Long doctor) {
        Integer count = jdbc.queryForObject("""
                SELECT COUNT(*) FROM doctor d JOIN admin_user u
                ON u.workspace_id=d.workspace_id AND u.doctor_id=d.id
                WHERE d.workspace_id=? AND d.id=? AND d.deleted=0 AND d.status=1
                AND u.deleted=0 AND u.status=1 AND u.role='DOCTOR'
                """, Integer.class, ClinicContext.workspaceId(), doctor);
        return count != null && count > 0;
    }

    void recommend(ConsultSession session, ConsultMessage message, Long serviceItemId) {
        int changed = jdbc.update("""
                INSERT INTO consult_referral (id,workspace_id,clinic_id,session_id,user_id,pet_id,service_item_id)
                SELECT ?,workspace_id,?,?,?,?,id FROM service_item
                WHERE workspace_id=? AND id=? AND status=1
                """, message.getId(), session.getClinicId(), session.getId(), session.getUserId(), session.getPetId(),
                ClinicContext.workspaceId(), serviceItemId);
        if (changed != 1) {
            throw new BizException("服务项目已调整，请重新选择");
        }
    }

    @Transactional
    public void bind(@Nullable Long referralId, @Nullable Boolean shareSummary, Appointment order) {
        if (referralId == null) {
            if (Boolean.TRUE.equals(shareSummary)) {
                throw new BizException("共享小结需要先选择到院建议");
            }
            return;
        }
        Long userId = UserContext.requireId();
        if (!userId.equals(order.getUserId()) || order.getId() == null) {
            throw BizException.forbidden("到院建议与当前预约不匹配");
        }
        int changed = jdbc.update("""
                UPDATE consult_referral r
                JOIN consult_session s ON s.workspace_id=r.workspace_id AND s.id=r.session_id AND s.clinic_id=r.clinic_id
                JOIN consult_message m ON m.workspace_id=r.workspace_id AND m.id=r.id AND m.session_id=s.id
                JOIN doctor d ON d.workspace_id=r.workspace_id AND d.id=? AND d.deleted=0 AND d.status=1
                JOIN clinic_service_item x ON x.workspace_id=r.workspace_id AND x.clinic_id=d.clinic_id
                     AND x.service_item_id=r.service_item_id
                JOIN service_item i ON i.workspace_id=r.workspace_id AND i.id=x.service_item_id AND i.status=1
                LEFT JOIN appointment prior ON prior.workspace_id=r.workspace_id AND prior.id=r.appointment_id
                SET r.appointment_id=?, r.target_clinic_id=d.clinic_id, r.share_summary=?, r.revoked_at=NULL
                WHERE r.workspace_id=? AND r.id=? AND r.user_id=? AND r.pet_id=?
                  AND s.user_id=r.user_id AND s.pet_id=r.pet_id AND s.moderate_status=0
                  AND m.hidden=0 AND m.msg_type='SUGGEST' AND r.service_item_id=?
                  AND (r.appointment_id IS NULL OR prior.status=3)
                """, order.getDoctorId(), order.getId(), Boolean.TRUE.equals(shareSummary), ClinicContext.workspaceId(),
                referralId, userId, order.getPetId(), order.getServiceItemId());
        if (changed != 1) {
            throw new BizException("该到院建议已使用、不可见或目标院区不提供该项目，请核对原预约和服务项目");
        }
    }

    public void revoke(Long referralId) {
        jdbc.update("""
                UPDATE consult_referral SET revoked_at=CURRENT_TIMESTAMP, share_summary=0
                WHERE workspace_id=? AND id=? AND user_id=? AND share_summary=1
                """, ClinicContext.workspaceId(), referralId, UserContext.requireId());
    }

    public @Nullable ReferralSummaryVo summary(Long appointmentId) {
        var results = jdbc.query("""
                SELECT s.summary, i.name, DATE_ADD(a.accept_time, INTERVAL 24 HOUR) AS expires_at
                FROM consult_referral r
                JOIN appointment a ON a.workspace_id=r.workspace_id AND a.id=r.appointment_id
                     AND a.clinic_id=r.target_clinic_id AND a.pet_id=r.pet_id AND a.user_id=r.user_id
                JOIN consult_session s ON s.workspace_id=r.workspace_id AND s.id=r.session_id AND s.clinic_id=r.clinic_id
                     AND s.user_id=r.user_id AND s.pet_id=r.pet_id
                JOIN consult_message m ON m.workspace_id=r.workspace_id AND m.id=r.id AND m.session_id=s.id
                JOIN service_item i ON i.workspace_id=r.workspace_id AND i.id=r.service_item_id
                WHERE r.workspace_id=? AND a.id=? AND a.doctor_id=? AND a.clinic_id=?
                  AND r.share_summary=1 AND r.revoked_at IS NULL AND s.moderate_status=0 AND m.hidden=0
                  AND a.status=1 AND a.pay_status=1 AND a.checked_in_at IS NOT NULL
                  AND a.deleted=0 AND a.accept_time<=CURRENT_TIMESTAMP
                  AND CURRENT_TIMESTAMP<DATE_ADD(a.accept_time, INTERVAL 24 HOUR)
                  AND s.summary IS NOT NULL AND s.summary<>''
                """, (rs, row) -> new ReferralSummaryVo(Objects.requireNonNull(rs.getString("summary")),
                Objects.requireNonNull(rs.getString("name")), Objects.requireNonNull(rs.getObject("expires_at", LocalDateTime.class))),
                ClinicContext.workspaceId(), appointmentId, UserContext.requireDoctorId(), ClinicContext.clinicId());
        return results.isEmpty() ? null : results.getFirst();
    }
}
