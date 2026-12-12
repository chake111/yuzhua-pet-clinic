package com.yuzhua.it;

import com.yuzhua.service.PaymentRecovery;
import com.yuzhua.task.PaymentOutboxTask;
import com.yuzhua.task.SchedulerLease;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.util.ReflectionTestUtils;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;

import java.time.Duration;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PaymentDeliveryIT extends MySqlITSupport {
    private static final String EVENT = "EXPIRE-901";
    @Autowired PaymentRecovery recovery;
    @Autowired SchedulerLease leases;

    @Test
    void rabbitConfirmsRedeliveryAndReturnsExactlyOneSlot() {
        String secret = UUID.randomUUID().toString();
        try (GenericContainer<?> broker = new GenericContainer<>("rabbitmq:4.1-alpine")
                .withEnv("RABBITMQ_DEFAULT_USER", "payment-it")
                .withEnv("RABBITMQ_DEFAULT_PASS", secret)
                .withExposedPorts(5672)
                .waitingFor(Wait.forLogMessage(".*Server startup complete.*", 1)
                        .withStartupTimeout(Duration.ofMinutes(2)))) {
            broker.start();
            var outbox = new PaymentOutboxTask(leases, recovery);
            ReflectionTestUtils.setField(outbox, "host", broker.getHost());
            ReflectionTestUtils.setField(outbox, "port", broker.getMappedPort(5672));
            ReflectionTestUtils.setField(outbox, "username", "payment-it");
            ReflectionTestUtils.setField(outbox, "password", secret);
            try {
                configureExpiredOrder();
                ReflectionTestUtils.invokeMethod(outbox, "publish");
                awaitConfirmation();
                assertEquals(3, queryInt("SELECT status FROM appointment WHERE id=901"));
                assertEquals(20, queryInt("SELECT remain_num FROM doctor_schedule WHERE id=9001"));
                jdbc.update("UPDATE outbox_event SET sent_at=NULL WHERE event_id=?", EVENT);
                ReflectionTestUtils.invokeMethod(outbox, "publish");
                awaitConfirmation();
                assertEquals(1, queryInt("SELECT COUNT(*) FROM mq_consumed_event WHERE event_id=?", EVENT));
                assertEquals(1, queryInt("SELECT COUNT(*) FROM appointment_action_log WHERE appointment_id=901"));
                assertTrue(recovery.pendingEvents().isEmpty());
                ReflectionTestUtils.invokeMethod(outbox, "publish");
            } finally {
                outbox.close();
            }
        }
    }

    @Test
    void repeatedPublishFailuresStillAllowDatabaseCompensation() {
        configureExpiredOrder();
        for (int i = 0; i < 5; i++) {
            recovery.failed(EVENT);
        }
        assertEquals(1, queryInt("SELECT COUNT(*) FROM dead_letter_event WHERE event_id=?", EVENT));
        recovery.dues().forEach(recovery::process);
        assertEquals(3, queryInt("SELECT status FROM appointment WHERE id=901"));
        assertEquals(20, queryInt("SELECT remain_num FROM doctor_schedule WHERE id=9001"));
        jdbc.update("UPDATE outbox_event SET ready_at=NOW(3) WHERE event_id=?", EVENT);
        recovery.consume(EVENT);
        assertEquals(1, queryInt("SELECT COUNT(*) FROM appointment_action_log WHERE appointment_id=901"));
    }

    private void configureExpiredOrder() {
        jdbc.update("""
                INSERT INTO appointment(id,order_no,user_id,doctor_id,pet_id,department_id,schedule_id,
                    appointment_date,amount,expires_at,clinic_id)
                VALUES (901,'MQ901',9001,9001,90001,9001,9001,CURDATE()+INTERVAL 1 DAY,80,NOW()-INTERVAL 3 MINUTE,1)
                """);
        jdbc.update("UPDATE doctor_schedule SET remain_num=19 WHERE id=9001");
        jdbc.update("""
                INSERT INTO outbox_event(event_id,workspace_id,clinic_id,event_type,aggregate_no,ready_at)
                VALUES (?,1,1,'EXPIRE','901',NOW(3))
                """, EVENT);
    }

    private void awaitConfirmation() {
        var sql = """
                SELECT COUNT(*) FROM outbox_event e JOIN mq_consumed_event c ON e.event_id=c.event_id
                WHERE e.sent_at IS NOT NULL AND e.event_id=?
                """;
        org.awaitility.Awaitility.await().atMost(Duration.ofSeconds(20)).until(() -> queryInt(sql, EVENT) == 1);
    }
}
