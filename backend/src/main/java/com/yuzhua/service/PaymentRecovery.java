package com.yuzhua.service;

import com.yuzhua.security.ClinicContext;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Objects;

@Component
@RequiredArgsConstructor
@Slf4j
public class PaymentRecovery {
    public record Job(long workspace, @Nullable Long clinic, String type, String number) {
        public void run(Runnable work) {
            ClinicContext.set(workspace, clinic);
            try {
                work.run();
            } finally {
                ClinicContext.clear();
            }
        }
    }

    private final JdbcTemplate jdbc;
    private final AppointmentService appointments;
    private final PaymentService payments;

    public List<Job> dues() {
        return jobs("""
                SELECT workspace_id,clinic_id,'EXPIRE',CAST(id AS CHAR) FROM appointment
                WHERE status=0 AND pay_status=0 AND deleted=0 AND expires_at<=NOW()
                    AND (COALESCE(payment_state,'')<>'VERIFYING' OR expires_at <= NOW()-INTERVAL 2 MINUTE)
                ORDER BY expires_at,id LIMIT 500
                """);
    }


    public List<Job> missedVisits() {
        return jobs("""
                SELECT a.workspace_id,a.clinic_id,'VISIT',CAST(a.id AS CHAR) FROM appointment a
                WHERE a.status=0 AND a.pay_status=1 AND a.deleted=0 AND a.checked_in_at IS NULL
                    AND COALESCE(a.payment_state,'')<>'VERIFYING'
                    AND (a.checkin_deadline<=NOW() OR (a.checkin_deadline IS NULL AND a.appointment_date<CURDATE()))
                    AND (a.workspace_id=1 OR EXISTS(SELECT 1 FROM demo_workspace w WHERE w.id=a.workspace_id
                       AND w.state='ACTIVE' AND w.expires_at>NOW() AND w.last_active_at>NOW()-INTERVAL 2 HOUR))
                ORDER BY a.checkin_deadline,a.id LIMIT 500
                """);
    }

    public List<Job> paymentChecks() {
        return jobs("""
                SELECT workspace_id,clinic_id,'PAYMENT',pay_no FROM payment_order
                WHERE next_check_at<=NOW() ORDER BY next_check_at LIMIT 64
                """);
    }

    public List<Job> refunds() {
        return jobs("""
                SELECT workspace_id,clinic_id,'REFUND',refund_no FROM refund_order
                WHERE next_check_at<=NOW() ORDER BY next_check_at LIMIT 64
                """);
    }

    private static final int EVENT_TYPE_COLUMN = 3;
    private static final int EVENT_NUMBER_COLUMN = 4;

    private List<Job> jobs(String sql) {
        return jdbc.query(sql, (rs, n) -> new Job(rs.getLong(1), rs.getObject(2, Long.class),
                Objects.requireNonNull(rs.getString(EVENT_TYPE_COLUMN)), Objects.requireNonNull(rs.getString(EVENT_NUMBER_COLUMN))));
    }

    private boolean claim(Job job) {
        return switch (job.type()) {
            case "PAYMENT" -> jdbc.update("""
                    UPDATE payment_order SET next_check_at=NOW()+INTERVAL 8 SECOND
                    WHERE workspace_id=? AND pay_no=? AND next_check_at<=NOW() AND status='PENDING'
                    """, job.workspace(), job.number()) == 1;
            case "REFUND" -> jdbc.update("""
                    UPDATE refund_order SET next_check_at=NOW()+INTERVAL 8 SECOND
                    WHERE workspace_id=? AND refund_no=? AND next_check_at<=NOW() AND status='PENDING'
                    """, job.workspace(), job.number()) == 1;
            default -> true;
        };
    }

    public void process(Job job) {
        job.run(() -> {
            try {
                if (!claim(job)) {
                    return;
                }
                switch (job.type()) {
                    case "VISIT" -> appointments.markMissedOne(Long.valueOf(job.number()));
                    case "EXPIRE" -> appointments.expireOne(Long.valueOf(job.number()));
                    case "PAYMENT" -> payments.reconcile(job.number());
                    case "REFUND" -> payments.refund(job.number());
                    default -> throw new IllegalStateException(job.type());
                }
            } catch (RuntimeException ex) {
                log.error("业务补偿失败，留待下轮 {} {}", job.type(), job.number(), ex);
            }
        });
    }

    public List<String> pendingEvents() {
        return jdbc.query("""
                SELECT event_id FROM outbox_event WHERE sent_at IS NULL AND ready_at<=NOW(3) ORDER BY ready_at LIMIT 64
                """, (rs, n) -> Objects.requireNonNull(rs.getString(1)));
    }

    public void sent(String id) {
        jdbc.update("UPDATE outbox_event SET sent_at=NOW() WHERE event_id=? AND sent_at IS NULL", id);
    }

    @Transactional
    public void failed(String id) {
        jdbc.update("""
                UPDATE outbox_event SET attempts=attempts+1,ready_at=TIMESTAMPADD(SECOND,LEAST(60,POW(2,attempts)),NOW())
                WHERE event_id=? AND sent_at IS NULL
                """, id);
        jdbc.update("""
                INSERT INTO dead_letter_event(event_id,workspace_id,clinic_id,reason)
                    SELECT event_id,workspace_id,clinic_id,'消息投递失败，数据库补偿中' FROM outbox_event
                    WHERE event_id=? AND attempts>=5
                ON DUPLICATE KEY UPDATE reason='消息投递失败，数据库补偿中'
                """, id);
    }

    @Transactional
    public void consume(String id) {
        var events = jdbc.query("""
                SELECT workspace_id,clinic_id,event_type,aggregate_no FROM outbox_event WHERE event_id=? AND ready_at<=NOW(3)
                """, (rs, n) -> new Job(rs.getLong(1), rs.getObject(2, Long.class),
                Objects.requireNonNull(rs.getString(EVENT_TYPE_COLUMN)), Objects.requireNonNull(rs.getString(EVENT_NUMBER_COLUMN))), id);
        if (events.isEmpty()) {
            return;
        }
        var job = events.getFirst();
        if (jdbc.update("""
                INSERT IGNORE INTO mq_consumed_event(event_id,workspace_id,clinic_id) VALUES (?,?,?)
                """, id, job.workspace(), job.clinic()) == 0) {
            return;
        }
        job.run(() -> {
            if ("EXPIRE".equals(job.type())) {
                appointments.expireOne(Long.valueOf(job.number()));
            } else if ("REFUND".equals(job.type())) {
                jdbc.update("""
                        UPDATE refund_order SET next_check_at=NOW()
                        WHERE workspace_id=? AND refund_no=? AND status='PENDING' AND attempts=0
                        """, job.workspace(), job.number());
            }
        });
    }
}
