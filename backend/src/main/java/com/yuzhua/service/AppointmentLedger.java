package com.yuzhua.service;

import com.yuzhua.entity.Appointment;
import com.yuzhua.mapper.AdminUserMapper;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.UserContext;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.Objects;

@Component
@RequiredArgsConstructor
public class AppointmentLedger {
    private final JdbcTemplate jdbc;

    public void action(Appointment a, String action, @Nullable String reason, @Nullable String refundNo) {
        var actor = UserContext.get();
        jdbc.update("""
                INSERT INTO appointment_action_log(workspace_id,clinic_id,appointment_id,actor_id,action_name,reason,refund_no)
                VALUES (?,?,?,?,?,?,?)
                """, ClinicContext.workspaceId(), a.getClinicId(), a.getId(),
                actor == null ? null : actor.getId(), action, reason, refundNo);
    }

    public void emit(Appointment a, String type, String number, LocalDateTime at) {
        jdbc.update("""
                INSERT INTO outbox_event(event_id,workspace_id,clinic_id,event_type,aggregate_no,ready_at)
                VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE event_id=event_id
                """, type + "-" + number, ClinicContext.workspaceId(), a.getClinicId(), type, number, at);
    }

    public boolean holdForVerification(Appointment a, LocalDateTime now) {
        Long count = jdbc.queryForObject("""
                SELECT COUNT(*) FROM payment_order
                WHERE workspace_id=? AND appointment_id=? AND status='PENDING'
                """, Long.class, ClinicContext.workspaceId(), a.getId());
        if (count == null || count == 0) {
            return false;
        }
        if (!"VERIFYING".equals(a.getPaymentState())) {
            jdbc.update("UPDATE appointment SET payment_state='VERIFYING' WHERE workspace_id=? AND id=?",
                    ClinicContext.workspaceId(), a.getId());
            jdbc.update("""
                    UPDATE payment_order SET next_check_at=? WHERE workspace_id=? AND appointment_id=? AND status='PENDING'
                    """, now, ClinicContext.workspaceId(), a.getId());
        }
        return true;
    }

    public String refund(Appointment a, String payNo, String reason) {
        String number = "R" + payNo;
        jdbc.update("""
                INSERT INTO refund_order(refund_no,workspace_id,clinic_id,pay_no,appointment_id,amount,status,reason,next_check_at)
                SELECT ?,workspace_id,clinic_id,pay_no,appointment_id,amount,'PENDING',?,NOW()
                FROM payment_order WHERE workspace_id=? AND appointment_id=? AND pay_no=? AND paid_at IS NOT NULL
                ON DUPLICATE KEY UPDATE refund_no=refund_no
                """, number, reason, ClinicContext.workspaceId(), a.getId(), payNo);
        if (Objects.requireNonNull(jdbc.queryForObject(
                "SELECT COUNT(*) FROM refund_order WHERE workspace_id=? AND refund_no=?",
                Long.class, ClinicContext.workspaceId(), number)) != 1) {
            throw new IllegalStateException("退款缺少原渠道交易");
        }
        emit(a, "REFUND", number, now());
        return number;
    }


    static final String UNAVAILABLE = """
                NOT EXISTS(
                  SELECT 1 FROM doctor_schedule s
                  JOIN doctor d ON s.workspace_id=d.workspace_id AND s.clinic_id=d.clinic_id AND d.id=s.doctor_id
                  JOIN clinic c ON s.workspace_id=c.workspace_id AND s.clinic_id=c.id
                  WHERE s.workspace_id=a.workspace_id AND s.id=a.schedule_id AND s.doctor_id=a.doctor_id AND s.clinic_id=a.clinic_id
                    AND (s.workspace_id=1 OR EXISTS(SELECT 1 FROM demo_workspace w WHERE w.id=s.workspace_id
                        AND w.state='ACTIVE' AND w.expires_at>NOW() AND w.last_active_at>NOW()-INTERVAL 2 HOUR))
                    AND s.clinic_cancelled_at IS NULL AND d.status=1 AND d.deleted=0 AND c.status=1
                    AND (%s)
                    AND (a.service_item_id IS NULL OR EXISTS(
                       SELECT 1 FROM clinic_service_item cs
                       JOIN service_item i ON i.workspace_id=cs.workspace_id AND i.id=cs.service_item_id
                       WHERE cs.workspace_id=s.workspace_id AND cs.clinic_id=s.clinic_id AND cs.service_item_id=a.service_item_id AND i.status=1
                    ))
                )
                """.formatted(AdminUserMapper.DOCTOR_ACCOUNT);

    public boolean clinicUnableToServe(Appointment a) {
        return !Boolean.FALSE.equals(jdbc.queryForObject("SELECT " + UNAVAILABLE
                + " FROM appointment a WHERE a.workspace_id=? AND a.id=?",
                Boolean.class, ClinicContext.workspaceId(), a.getId()));
    }

    // 有效预约仅跟踪入账流水。关单后的多笔迟到款优先显示仍需核实的退款。
    void refreshRefund(Long id) {
        jdbc.update("""
                UPDATE appointment a SET refund_status=(
                    SELECT CASE WHEN SUM(r.status='MANUAL')>0 THEN 'MANUAL'
                                WHEN SUM(r.status='PENDING')>0 THEN 'PENDING' ELSE 'REFUNDED' END
                    FROM payment_order p JOIN refund_order r ON r.pay_no=p.pay_no AND r.workspace_id=p.workspace_id
                    WHERE p.workspace_id=a.workspace_id AND p.appointment_id=a.id
                    AND (a.settled_pay_no IS NULL OR a.settled_pay_no=p.pay_no)
                ) WHERE a.workspace_id=? AND a.id=? AND (a.settled_pay_no IS NULL OR EXISTS(
                    SELECT 1 FROM refund_order r WHERE r.workspace_id=a.workspace_id AND r.pay_no=a.settled_pay_no))
                """, ClinicContext.workspaceId(), id);
    }

    public boolean hasOpenTransactions(long workspaceId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM payment_order WHERE workspace_id=? AND status='PENDING')
                    OR EXISTS(SELECT 1 FROM refund_order WHERE workspace_id=? AND status<>'REFUNDED')
                """, Boolean.class, workspaceId, workspaceId));
    }

    public LocalDateTime now() {
        return Objects.requireNonNull(jdbc.queryForObject("SELECT NOW(3)", LocalDateTime.class));
    }
}
