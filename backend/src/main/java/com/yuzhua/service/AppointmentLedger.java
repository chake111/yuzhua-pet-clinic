package com.yuzhua.service;

import com.yuzhua.entity.Appointment;
import com.yuzhua.mapper.AppointmentMapper;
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

    public boolean contactRecorded(Appointment a) {
        // 只接受最近一次停诊之后的联系记录，同秒内按日志主键排序。
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT COALESCE((
                    SELECT action_name='CLINIC_CONTACT' FROM appointment_action_log
                    WHERE workspace_id=? AND clinic_id=? AND appointment_id=?
                      AND action_name IN ('CLINIC_CONTACT','CLINIC_MANUAL')
                    ORDER BY id DESC LIMIT 1
                ), FALSE)
                """, Boolean.class, ClinicContext.workspaceId(), a.getClinicId(), a.getId()));
    }

    public boolean clinicUnableToServe(Appointment a) {
        return !Boolean.FALSE.equals(jdbc.queryForObject("SELECT " + AppointmentMapper.UNAVAILABLE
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

    public LocalDateTime now() {
        return Objects.requireNonNull(jdbc.queryForObject("SELECT NOW(3)", LocalDateTime.class));
    }
}
