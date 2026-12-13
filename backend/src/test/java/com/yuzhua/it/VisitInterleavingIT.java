package com.yuzhua.it;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.time.LocalDate;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

class VisitInterleavingIT extends MySqlITSupport {

    @Test
    void paidOrderCancelledByStaffAndOwnerAtOnceHasOneRefundAndOneRelease() throws Exception {
        String client = loginToken(mockMvc, "ituser");
        String staff = loginAdminToken(mockMvc, "itadmin");
        long id = createAppointment(mockMvc, client, FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID, "复诊")
                .path("data").path("id").asLong();
        jdbc.update("UPDATE appointment SET pay_status=1,settled_pay_no='P-CANCEL' WHERE id=?", id);
        jdbc.update("""
                INSERT INTO payment_order(pay_no,workspace_id,clinic_id,appointment_id,user_id,amount,channel,status,expires_at,paid_at)
                SELECT 'P-CANCEL',workspace_id,clinic_id,id,user_id,amount,'MOCK','PAID',NOW(),NOW() FROM appointment WHERE id=?
                """, id);
        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var one = executor.submit(() -> cancel(start, "admin", id, staff));
            var two = executor.submit(() -> cancel(start, "client", id, client));
            start.countDown();
            assertThat(new int[]{one.get(30, TimeUnit.SECONDS), two.get(30, TimeUnit.SECONDS)})
                    .containsExactlyInAnyOrder(200, 400);
        }
        assertThat(queryInt("SELECT COUNT(*) FROM refund_order WHERE pay_no='P-CANCEL'")).isOne();
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=9001")).isEqualTo(20);
        assertThat(queryString("SELECT refund_status FROM appointment WHERE id=?", id)).isEqualTo("PENDING");
    }

    private int cancel(CountDownLatch start, String role, long order, String token) throws Exception {
        start.await();
        return responseJson(mockMvc.perform(post("/" + role + "/appointment/{id}/cancel", order)
                .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"取消重复预约\"}")
                .header(authHeaderName(), bearer(token))).andReturn()).path("code").asInt();
    }

    @Test
    void releaseAndLastSlotBookingCannotCreatePhantomCapacity() throws Exception {
        jdbc.update("UPDATE doctor_schedule SET remain_num=1,total_num=1 WHERE id=9001");
        String owner = loginToken(mockMvc, "ituser");
        long id = createAppointment(mockMvc, owner, FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID, "已占用")
                .path("data").path("id").asLong();
        // A second owner and their pet contest the final slot.
        jdbc.update("INSERT INTO sys_user(id,username,password,nickname) VALUES(9401,'visitor9401',?,'新访客')",
                SEED_PASSWORD_HASH);
        jdbc.update("UPDATE pet SET user_id=9401 WHERE id=?", FIRST_PET_ID + 1);
        String visitor = loginToken(mockMvc, "visitor9401");
        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var release = executor.submit(() -> cancel(start, "client", id, owner));
            var booking = executor.submit(() -> {
                start.await();
                return bookLast(visitor);
            });
            start.countDown();
            assertThat(release.get(30, TimeUnit.SECONDS)).isEqualTo(200);
            int code = booking.get(30, TimeUnit.SECONDS);
            assertThat(code).isIn(200, 400);
            if (code == 400) assertThat(bookLast(visitor)).isEqualTo(200);
        }
        assertThat(queryInt("SELECT COUNT(*) FROM appointment WHERE status=0 AND schedule_id=9001")).isOne();
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=9001")).isZero();
        assertThat(queryInt("SELECT queue_no FROM appointment WHERE user_id=9401")).isEqualTo(2);
    }

    private int bookLast(String token) throws Exception {
        return responseJson(mockMvc.perform(post("/client/appointment")
                .header(authHeaderName(), bearer(token)).header("Idempotency-Key", "find-last-slot")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"petId\":90002,\"doctorId\":9001,\"scheduleId\":9001,\"symptom\":\"新预约\"}"))
                .andReturn()).path("code").asInt();
    }

    @Test
    void staleCapacityEditMustNotOverwriteNewTotal() throws Exception {
        String admin = loginAdminToken(mockMvc, "itadmin");
        int[] totals = {24, 18};
        for (int total : totals) {
            var request = put("/admin/schedule/9001").header(authHeaderName(), bearer(admin))
                    .contentType(MediaType.APPLICATION_JSON).content("""
                            {"doctorId":9001,"workDate":"%s","startTime":"18:00:00","endTime":"21:30:00",
                             "period":3,"totalNum":%d,"expectedTotalNum":20}
                            """.formatted(LocalDate.now().plusDays(1), total));
            mockMvc.perform(request).andExpect(jsonPath("$.code").value(total == 24 ? 200 : 400));
        }
        assertThat(queryInt("SELECT total_num FROM doctor_schedule WHERE id=9001")).isEqualTo(24);
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=9001")).isEqualTo(24);
    }

    @Test
    void retryingClinicCancellationClosesUnpaidOrderOnlyOnceAndKeepsOngoingVisit() throws Exception {
        String client = loginToken(mockMvc, "ituser");
        String staff = loginAdminToken(mockMvc, "itadmin");
        long unpaid = createAppointment(mockMvc, client, FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID, "初诊")
                .path("data").path("id").asLong();
        long started = createAppointment(mockMvc, client, FIRST_PET_ID + 1, IT_DOCTOR_ID, IT_SCHEDULE_ID, "复诊")
                .path("data").path("id").asLong();
        jdbc.update("UPDATE appointment SET pay_status=1,checked_in_at=NOW(),accept_time=NOW(),status=1 WHERE id=?", started);
        for (int attempt = 0; attempt < 2; attempt++) {
            var result = mockMvc.perform(post("/admin/schedule/9001/cancel-clinic")
                            .header(authHeaderName(), bearer(staff)).contentType(MediaType.APPLICATION_JSON)
                            .content("{\"reason\":\"设备检修\"}"))
                    .andExpect(jsonPath("$.code").value(200))
                    .andExpect(jsonPath("$.data.closed.length()").value(attempt == 0 ? 1 : 0))
                    .andExpect(jsonPath("$.data.refunded.length()").value(0));
            if (attempt == 0) {
                result.andExpect(jsonPath("$.data.closed[0]").value(unpaid))
                        .andExpect(jsonPath("$.data.manual[0]").value(started));
            }
        }
        assertThat(queryInt("SELECT status FROM appointment WHERE id=?", unpaid)).isEqualTo(3);
        assertThat(queryInt("SELECT status FROM appointment WHERE id=?", started)).isOne();
        assertThat(queryInt("SELECT COUNT(*) FROM refund_order")).isZero();
    }
}
