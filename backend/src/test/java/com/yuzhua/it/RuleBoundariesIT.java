package com.yuzhua.it;

import com.yuzhua.security.UserContext;
import com.yuzhua.service.AppointmentService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.http.MediaType;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class RuleBoundariesIT extends MySqlITSupport {

    @Autowired
    private AppointmentService appointments;

    @Test
    void emptyAppointmentPageHasExactWireDefaults() throws Exception {
        String token = loginToken(mockMvc, "ituser");
        var response = mockMvc.perform(get("/client/appointment/page").header(authHeaderName(), bearer(token)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andReturn();
        assertThat(responseJson(response).path("data")).isEqualTo(objectMapper.readTree("""
                {"records":[],"total":0,"current":1,"size":10,"pages":0}
                """));
    }

    @Test
    void editingDoctorCannotOverwriteAggregates() throws Exception {
        jdbc.update("UPDATE doctor SET rating=4.3, review_count=7, appointment_count=12 WHERE id=?", IT_DOCTOR_ID);
        String token = loginAdminToken(mockMvc, "itadmin");
        mockMvc.perform(put("/admin/doctor/{id}", IT_DOCTOR_ID)
                        .header(authHeaderName(), bearer(token)).contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"name":"新名称","departmentId":9001,"consultationFee":90,
                                 "rating":1.1,"reviewCount":61,"appointmentCount":72}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));
        assertThat(queryInt("""
                SELECT COUNT(*) FROM doctor WHERE id=? AND name='新名称' AND consultation_fee=90
                    AND rating=4.3 AND review_count=7 AND appointment_count=12
                """, IT_DOCTOR_ID)).isOne();
    }

    @Test
    void omittedNoticeStatusDefaultsToDraftThenPreservesPublication() throws Exception {
        String auth = bearer(loginAdminToken(mockMvc, "itadmin"));
        mockMvc.perform(post("/admin/notice").header(authHeaderName(), auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"初稿\",\"content\":\"内容\"}"))
                .andExpect(jsonPath("$.code").value(200));
        int id = queryInt("SELECT id FROM notice WHERE status=0 AND publish_time IS NULL AND publish_by IS NULL");
        mockMvc.perform(patch("/admin/notice/{id}/status", id).header(authHeaderName(), auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":1}"))
                .andExpect(jsonPath("$.code").value(200));
        var published = queryDateTime("SELECT publish_time FROM notice WHERE id=?", id);
        assertThat(published).isNotNull();
        mockMvc.perform(put("/admin/notice/{id}", id).header(authHeaderName(), auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"修订\",\"content\":\"正文\"}"))
                .andExpect(jsonPath("$.code").value(200));
        assertThat(queryInt("""
                SELECT COUNT(*) FROM notice WHERE id=? AND title='修订'
                    AND status=1 AND publish_by=9001 AND publish_time=?
                """, id, published)).isOne();
    }

    @Test
    void cancellationReleasesCapacityWithoutReusingQueueNumber() throws Exception {
        String token = loginToken(mockMvc, "ituser");
        jdbc.update("UPDATE doctor_schedule SET total_num=1, remain_num=1 WHERE id=?", IT_SCHEDULE_ID);
        long id = createAppointment(mockMvc, token, FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID, "首次")
                .path("data").path("id").asLong();
        mockMvc.perform(post("/client/appointment/{id}/cancel", id).header(authHeaderName(), bearer(token))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"重约\"}"))
                .andExpect(jsonPath("$.code").value(200));
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=?", IT_SCHEDULE_ID)).isOne();
        assertThat(queryInt("SELECT last_queue_no FROM doctor_schedule WHERE id=?", IT_SCHEDULE_ID)).isOne();
        var second = createAppointment(mockMvc, token, FIRST_PET_ID + 1, IT_DOCTOR_ID, IT_SCHEDULE_ID, "重约");
        assertThat(second.path("data").path("queueNo").asInt()).isEqualTo(2);
        assertThat(queryInt("SELECT queue_no FROM appointment WHERE id=?", id)).isOne();
    }

    @Test
    void failedInsertRollsBackCapacityAndCounterTogether() {
        jdbc.execute("ALTER TABLE appointment ADD CONSTRAINT reject_first_test_booking CHECK (queue_no <> 1)");
        try {
            UserContext.set(clientUser());
            assertThatThrownBy(() -> appointments.create(appointmentForm(FIRST_PET_ID)))
                    .isInstanceOf(DataAccessException.class).hasStackTraceContaining("reject_first_test_booking");
            assertThat(queryInt("SELECT COUNT(*) FROM appointment")).isZero();
            assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=?", IT_SCHEDULE_ID)).isEqualTo(20);
            assertThat(queryInt("SELECT last_queue_no FROM doctor_schedule WHERE id=?", IT_SCHEDULE_ID)).isZero();
        } finally {
            UserContext.clear();
            jdbc.execute("ALTER TABLE appointment DROP CHECK reject_first_test_booking");
        }
    }
}
