package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.CancelSource;
import com.yuzhua.domain.enums.PayStatus;
import com.yuzhua.domain.policy.VisitWindow;
import com.yuzhua.dto.PaymentForm;
import com.yuzhua.entity.Appointment;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.UserContext;
import com.yuzhua.vo.PaymentVo;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.Objects;
import java.util.UUID;

@Component
@Slf4j
@RequiredArgsConstructor
public class PaymentStore {
    private static final String SELECT = """
            SELECT p.*, r.status AS refund_status FROM payment_order p
            LEFT JOIN refund_order r ON p.workspace_id=r.workspace_id AND p.pay_no=r.pay_no
            WHERE p.workspace_id=? AND p.pay_no=?
            """;

    private final JdbcTemplate jdbc;
    private final AppointmentLedger ledger;
    private final AppointmentMapper mapper;
    private final AppointmentService appointments;

    @Transactional
    public PaymentVo reserve(PaymentForm form) {
        Appointment a = lock(form.appointmentId());
        if (!UserContext.requireId().equals(a.getUserId())) {
            throw BizException.notFound("预约记录");
        }
        if (a.getStatus() != AppointmentStatus.PENDING || a.getPayStatus() != PayStatus.UNPAID
                || a.getExpiresAt() == null || !ledger.now().isBefore(a.getExpiresAt())) {
            throw new BizException("订单已关闭、已付款或已过支付截止时间，请刷新查看");
        }
        if (ledger.clinicUnableToServe(a)) {
            throw new BizException("门诊无法履约，请联系院方或改约其他医生");
        }
        long scope = ClinicContext.workspaceId();
        var existing = jdbc.queryForList("""
                SELECT pay_no FROM payment_order WHERE workspace_id=? AND appointment_id=? AND channel=?
                """, String.class, scope, a.getId(), form.channel());
        if (!existing.isEmpty()) {
            return read(existing.getFirst());
        }
        String number = "P" + UUID.randomUUID().toString().replace("-", "");
        jdbc.update("""
                INSERT INTO payment_order(pay_no,workspace_id,clinic_id,appointment_id,user_id,amount,channel,status,
                    expires_at,next_check_at) VALUES (?,?,?,?,?,?,?,'PENDING',?,NOW() + INTERVAL 5 SECOND)
                """, number, scope, a.getClinicId(), a.getId(), a.getUserId(), a.getAmount(), form.channel(), a.getExpiresAt());
        ledger.action(a, "PAY_REQUEST_" + form.channel(), null, null);
        return read(number);
    }

    public PaymentVo checkout(PaymentVo payment, String url) {
        jdbc.update("""
                UPDATE payment_order SET checkout_url=? WHERE workspace_id=? AND pay_no=? AND status='PENDING'
                """, url, ClinicContext.workspaceId(), payment.payNo());
        return read(payment.payNo());
    }

    public PaymentVo mine(String payNo) {
        var orders = jdbc.query(SELECT + " AND p.user_id=?", PaymentStore::map,
                ClinicContext.workspaceId(), payNo, UserContext.requireId());
        return orders.stream().findFirst().orElseThrow(() -> BizException.notFound("支付订单"));
    }

    public PaymentVo read(String payNo) {
        return jdbc.query(SELECT, PaymentStore::map, ClinicContext.workspaceId(), payNo).stream()
                .findFirst().orElseThrow(() -> BizException.notFound("支付订单"));
    }

    public long scopeForVerifiedTrade(String payNo, String channel) {
        return jdbc.query("SELECT workspace_id FROM payment_order WHERE pay_no=? AND channel=?",
                (rs, n) -> rs.getLong(1), payNo, channel).stream().findFirst().orElseThrow(() -> BizException.notFound("支付订单"));
    }

    private static PaymentVo map(ResultSet rs, int row) throws SQLException {
        return new PaymentVo(rs.getString("pay_no"), rs.getLong("appointment_id"), rs.getString("channel"),
                rs.getString("status"), rs.getBigDecimal("amount"), rs.getString("checkout_url"),
                rs.getObject("expires_at", LocalDateTime.class), rs.getString("refund_status"));
    }

    private Appointment lock(Long appointmentId) {
        Appointment a = mapper.selectByIdForUpdate(appointmentId);
        if (a == null || !Objects.equals(a.getWorkspaceId(), ClinicContext.workspaceId())) {
            throw BizException.notFound("预约记录");
        }
        return a;
    }

    @Transactional
    public void settle(PaymentVo order, PaymentGateway.Receipt receipt) {
        if (!order.payNo().equals(receipt.payNo()) || order.amount().compareTo(receipt.amount()) != 0
                || receipt.tradeNo().isBlank()) {
            throw new BizException("交易号或金额与原单不一致");
        }
        Appointment a = lock(order.appointmentId());
        long scope = ClinicContext.workspaceId();
        var known = jdbc.queryForList("""
                SELECT channel_trade_no FROM payment_order WHERE workspace_id=? AND pay_no=? FOR UPDATE
                """, String.class, scope, order.payNo());
        if (known.isEmpty()) {
            throw BizException.notFound("支付订单");
        }
        if (known.getFirst() != null) {
            if (!receipt.tradeNo().equals(known.getFirst())) {
                throw new BizException("同一支付尝试的渠道交易号不一致");
            }
            return;
        }
        boolean hold = canSettle(a, order, receipt);
        jdbc.update("""
                UPDATE payment_order SET channel_trade_no=?,paid_at=?,status=?,next_check_at=NULL
                WHERE workspace_id=? AND pay_no=?
                """, receipt.tradeNo(), receipt.paidAt(), hold ? "PAID" : "RETURNING", scope, order.payNo());
        if (hold) {
            jdbc.update("""
                    UPDATE appointment SET pay_status=1,pay_type=?,pay_time=?,settled_pay_no=?,payment_state='PAID'
                    WHERE workspace_id=? AND id=?
                    """, order.channel(), receipt.paidAt(), order.payNo(), scope, a.getId());
            ledger.action(a, "PAID", order.payNo(), null);
        } else {
            String refund = ledger.refund(a, order.payNo(), "超时、退号或重复渠道收款");
            if (a.getSettledPayNo() == null) {
                jdbc.update("UPDATE appointment SET refund_status='PENDING' WHERE workspace_id=? AND id=?", scope, a.getId());
            }
            ledger.action(a, "EXTRA_PAYMENT", order.payNo(), refund);
        }
    }

    private boolean canSettle(Appointment a, PaymentVo order, PaymentGateway.Receipt receipt) {
        boolean pending = a.getStatus() == AppointmentStatus.PENDING && a.getPayStatus() == PayStatus.UNPAID;
        boolean stopped = pending && ledger.clinicUnableToServe(a);
        if (stopped) {
            appointments.cancelLocked(a, "院方停诊：门诊无法履约，请另约其他医生", CancelSource.CLINIC);
        }
        return pending && !stopped
                && a.getSettledPayNo() == null && receipt.paidAt().isBefore(order.expiresAt())
                && ledger.now().isBefore(order.expiresAt().plusMinutes(VisitWindow.VERIFICATION_MINUTES));
    }

    @Transactional
    public void refunded(PaymentVo order, String number) {
        Appointment a = lock(order.appointmentId());
        long scope = ClinicContext.workspaceId();
        int changed = jdbc.update("""
                UPDATE refund_order SET status='REFUNDED',next_check_at=NULL,completed_at=NOW()
                WHERE workspace_id=? AND pay_no=? AND refund_no=? AND status<>'REFUNDED'
                """, scope, order.payNo(), number);
        if (changed == 0) {
            return;
        }
        jdbc.update("UPDATE payment_order SET status='REFUNDED' WHERE workspace_id=? AND pay_no=?", scope, order.payNo());
        jdbc.update("""
                UPDATE appointment SET refund_status='REFUNDED',pay_status=IF(settled_pay_no=?,2,pay_status)
                WHERE workspace_id=? AND id=? AND (settled_pay_no=? OR settled_pay_no IS NULL)
                """, order.payNo(), scope, a.getId(), order.payNo());
        ledger.action(a, "REFUNDED", order.payNo(), number);
    }

    @Transactional
    public void deferRefund(PaymentVo order, String number) {
        long scope = ClinicContext.workspaceId();
        int manual = jdbc.update("""
                UPDATE refund_order SET attempts=attempts+1,status='MANUAL',next_check_at=NULL
                WHERE workspace_id=? AND pay_no=? AND refund_no=? AND status='PENDING' AND attempts>=5
                """, scope, order.payNo(), number);
        if (manual == 0) {
            jdbc.update("""
                    UPDATE refund_order SET attempts=attempts+1,next_check_at=TIMESTAMPADD(SECOND,POW(2,attempts),NOW())
                    WHERE workspace_id=? AND pay_no=? AND refund_no=? AND status='PENDING'
                    """, scope, order.payNo(), number);
            return;
        }
        log.error("退款持续失败，请核实原退款号 {}，工作空间 {}", number, scope);
        jdbc.update("""
                UPDATE appointment SET refund_status='MANUAL'
                WHERE workspace_id=? AND id=? AND (settled_pay_no=? OR settled_pay_no IS NULL)
                """, scope, order.appointmentId(), order.payNo());
        jdbc.update("""
                INSERT INTO dead_letter_event(event_id,workspace_id,clinic_id,reason)
                SELECT CONCAT('REFUND-',refund_no),workspace_id,clinic_id,'退款持续失败，请人工核对原单'
                FROM refund_order WHERE workspace_id=? AND refund_no=?
                ON DUPLICATE KEY UPDATE reason='退款持续失败，请人工核对原单'
                """, scope, number);
    }

    public void checked(PaymentVo order, boolean closed) {
        jdbc.update("""
                UPDATE payment_order SET status=?, next_check_at=IF(?,NULL,IF(expires_at<NOW()-INTERVAL 2 MINUTE,
                    NOW()+INTERVAL 1 MINUTE, LEAST(NOW()+INTERVAL 5 SECOND,
                    IF(expires_at>NOW(),expires_at,NOW()+INTERVAL 5 SECOND))))
                WHERE workspace_id=? AND pay_no=? AND status='PENDING'
                """, closed ? "CLOSED" : "PENDING", closed, ClinicContext.workspaceId(), order.payNo());
    }

}
