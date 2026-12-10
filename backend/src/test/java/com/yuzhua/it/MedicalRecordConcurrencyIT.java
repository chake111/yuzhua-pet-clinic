package com.yuzhua.it;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DuplicateKeyException;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

class MedicalRecordConcurrencyIT extends MySqlITSupport {

    @Test
    void concurrentFirstWritesForSameAppointmentAllowOneRecord() throws Exception {
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(() -> insertWhenReady(ready, start, "record-a", 1));
            var second = executor.submit(() -> insertWhenReady(ready, start, "record-b", 0));
            try {
                assertThat(ready.await(10, TimeUnit.SECONDS)).isTrue();
            } finally {
                start.countDown();
            }
            assertThat(first.get(10, TimeUnit.SECONDS) + second.get(10, TimeUnit.SECONDS)).isEqualTo(1);
        }
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM medical_record WHERE appointment_id = 101",
                Integer.class)).isEqualTo(1);
    }

    private int insertWhenReady(CountDownLatch ready, CountDownLatch start, String number, int deleted)
            throws InterruptedException {
        ready.countDown();
        if (!start.await(10, TimeUnit.SECONDS)) {
            throw new AssertionError("concurrent insert did not start");
        }
        try {
            return jdbc.update("""
                    INSERT INTO medical_record
                      (record_no, appointment_id, user_id, pet_id, doctor_id, department_id, visit_date, diagnosis, deleted)
                    VALUES (?, 101, 1, 1, 1, 1, CURRENT_DATE, 'test', ?)
                    """, number, deleted);
        } catch (DuplicateKeyException expected) {
            return 0;
        }
    }
}
