package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.common.PageResult;
import com.yuzhua.dto.PageQuery;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.UserContext;
import com.yuzhua.vo.RefundEntryVo;
import com.yuzhua.vo.VisitFollowUpVo;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class ClinicOperationsService {
    private final JdbcTemplate db;
    private final AppointmentService appointments;
    private final AppointmentLedger ledger;

    private static final String SCOPE = """
            WHERE a.workspace_id=? AND (? IS NULL OR a.clinic_id=?) AND a.deleted=0
            """;

    public PageResult<VisitFollowUpVo> visits(PageQuery page, boolean history, @Nullable Long doctorId) {
        String from = """
                FROM appointment a JOIN doctor d ON d.workspace_id=a.workspace_id AND d.id=a.doctor_id
                LEFT JOIN appointment_action_log l ON l.id=(
                    SELECT MAX(t.id) FROM appointment_action_log t
                    WHERE t.workspace_id=a.workspace_id AND t.appointment_id=a.id AND t.clinic_id=a.clinic_id
                    AND t.action_name IN ('CLINIC_CONTACT','CLINIC_MANUAL','CANCEL_CLINIC'))
                LEFT JOIN admin_user u ON u.workspace_id=l.workspace_id AND u.id=l.actor_id
                """ + SCOPE;
        if (history) {
            from += " AND l.id IS NOT NULL";
        } else {
            from += " AND a.status IN (0,1) AND " + (doctorId == null ? AppointmentMapper.UNAVAILABLE : "a.doctor_id=" + doctorId);
        }
        return query(page, """
                SELECT a.id,a.order_no,d.name,a.schedule_id,a.appointment_date,a.status,a.checked_in_at,
                       u.real_name,l.reason,l.created_at,l.action_name
                """, from, history ? "l.id DESC" : "a.appointment_date,a.id", (r, n) -> new VisitFollowUpVo(
                r.getLong("id"), r.getString("order_no"), r.getString("name"), r.getObject("schedule_id", Long.class),
                r.getObject("appointment_date", LocalDate.class), r.getInt("status"), r.getTimestamp("checked_in_at") != null,
                r.getString("real_name"), r.getString("reason"), r.getObject("created_at", LocalDateTime.class), "CLINIC_CONTACT".equals(r.getString("action_name"))));
    }

    public PageResult<RefundEntryVo> refunds(PageQuery page, boolean history) {
        String from = """
                FROM refund_order r JOIN payment_order p ON p.pay_no=r.pay_no AND p.workspace_id=r.workspace_id
                    AND p.clinic_id=r.clinic_id AND p.appointment_id=r.appointment_id
                JOIN appointment a ON a.workspace_id=r.workspace_id AND a.id=r.appointment_id AND a.clinic_id=r.clinic_id
                """ + SCOPE + (history ? "" : " AND r.status<>'REFUNDED'");
        return query(page, """
                SELECT a.id,a.order_no,p.channel,p.pay_no,r.refund_no,r.amount,r.status,r.reason,p.paid_at,r.completed_at
                """, from, "r.status='MANUAL' DESC,r.created_at DESC,r.refund_no", (r, n) -> new RefundEntryVo(
                r.getLong("id"), r.getString("order_no"), r.getString("channel"), r.getString("pay_no"),
                r.getString("refund_no"), r.getBigDecimal("amount"), r.getString("status"), r.getString("reason"),
                r.getObject("paid_at", LocalDateTime.class), r.getObject("completed_at", LocalDateTime.class)));
    }

    private <T> PageResult<T> query(PageQuery page, String columns, String from, String sort, RowMapper<T> map) {
        var actor = UserContext.require();
        if (!actor.isAdmin()) throw BizException.forbidden("仅院方管理员可核对");
        long workspace = ClinicContext.workspaceId();
        var clinic = actor.getClinicId();
        long total = Objects.requireNonNull(db.queryForObject("SELECT COUNT(*) " + from, Long.class, workspace, clinic, clinic));
        long current = page.getPageNum();
        int size = page.getPageSize();
        var rows = db.query(columns + from + " ORDER BY " + sort + " LIMIT ? OFFSET ?", map,
                workspace, clinic, clinic, size, (current - 1) * size);
        return new PageResult<>(rows, total, current, size, (total + size - 1) / size);
    }

    @Transactional
    public void retry(Long id, String number) {
        if (!UserContext.require().isAdmin()) throw BizException.forbidden("仅院方管理员可核对");
        var order = appointments.lockForWrite(id);
        long workspace = ClinicContext.workspaceId();
        int updated = db.update("""
                UPDATE refund_order r JOIN payment_order p ON p.workspace_id=r.workspace_id AND p.clinic_id=r.clinic_id
                AND p.appointment_id=r.appointment_id AND p.pay_no=r.pay_no AND p.amount=r.amount
                SET r.status='PENDING',r.attempts=0,r.next_check_at=NOW()
                WHERE r.workspace_id=? AND r.clinic_id=? AND r.appointment_id=? AND r.refund_no=?
                AND r.refund_no=CONCAT('R',r.pay_no) AND r.status='MANUAL' AND p.paid_at IS NOT NULL
                """, workspace, order.getClinicId(), id, number);
        if (updated != 1) throw new BizException("请核对原退款号并刷新处理状态");
        ledger.refreshRefund(id);
        ledger.action(order, "REFUND_RECHECK", "按原退款号重新核实", number);
    }
}
