package com.yuzhua.it;

import com.yuzhua.service.AppointmentService;
import com.yuzhua.task.AppointmentSweepTask;
import jakarta.servlet.ServletContext;
import jakarta.websocket.server.ServerContainer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.MediaType;
import org.springframework.scheduling.annotation.Scheduled;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

class ClinicalInvariantsIT extends MySqlITSupport {

    @Autowired
    private AppointmentService appointments;

    @Test
    void repeatedConsultationsAndClosureLeaveOrdersAndCapacityUntouched() throws Exception {
        jdbc.update("INSERT INTO admin_user(username,password,real_name,role,doctor_id,clinic_id) "
                + "VALUES('itcare',?,'问诊医生','DOCTOR',9001,1)", SEED_PASSWORD_HASH);
        String auth = bearer(loginToken(mockMvc, "ituser"));
        for (int i = 0; i < 2; i++) {
            var result = mockMvc.perform(post("/client/consult/sessions").header(authHeaderName(), auth)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"petId\":90001,\"doctorId\":9001,\"symptom\":\"咳嗽\"}"))
                    .andExpect(jsonPath("$.code").value(200))
                    .andExpect(jsonPath("$.data.status").value(0))
                    .andReturn();
            long id = responseJson(result).path("data").path("id").asLong();
            assertThat(queryInt("SELECT COUNT(*) FROM appointment")).isZero();
            assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=?", IT_SCHEDULE_ID)).isEqualTo(20);
            mockMvc.perform(post("/client/consult/{id}/close", id).header(authHeaderName(), auth))
                    .andExpect(jsonPath("$.code").value(200));
        }
        assertThat(queryInt("SELECT COUNT(*) FROM consult_session")).isEqualTo(2);
        assertThat(queryInt("SELECT COUNT(*) FROM appointment")).isZero();
        assertThat(queryInt("SELECT COUNT(*) FROM medical_record")).isZero();
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=?", IT_SCHEDULE_ID)).isEqualTo(20);
    }

    @Test
    void missedSweepRunsAtCheckinDeadlineWithDailyFallback() throws Exception {
        var deadlineTask = AppointmentSweepTask.class.getMethod("visitDeadlines");
        assertThat(deadlineTask.getAnnotation(Scheduled.class).fixedDelay()).isBetween(1L, 15000L);
        var task = AppointmentSweepTask.class.getMethod("markMissed");
        assertThat(task.getAnnotation(Scheduled.class).cron()).isEqualTo("0 30 0 * * ?");
        assertThat(task.getAnnotation(EventListener.class).value()).contains(ApplicationReadyEvent.class);
        String token = loginToken(mockMvc, "ituser");
        long id = createAppointment(mockMvc, token, FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID, "就诊")
                .path("data").path("id").asLong();
        jdbc.update("UPDATE appointment SET pay_status=1, checkin_deadline=NULL, appointment_date=? WHERE id=?", LocalDate.now(), id);
        assertThat(appointments.markMissedOne(id)).isFalse();
        jdbc.update("UPDATE appointment SET checkin_deadline=NOW() WHERE id=?", id);
        assertThat(appointments.markMissedOne(id)).isTrue();
        assertThat(appointments.markMissedOne(id)).isFalse();
        assertThat(queryInt("SELECT COUNT(*) FROM appointment WHERE id=? AND status=4 AND pay_status=1", id)).isOne();
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=?", IT_SCHEDULE_ID)).isEqualTo(19);
    }

    @Test
    void recordUniquenessIncludesSoftDeletedRows() {
        String insert = """
                INSERT INTO medical_record (record_no, appointment_id, user_id, pet_id, doctor_id,
                    department_id, visit_date, diagnosis, deleted)
                VALUES (?, ?, 9001, 90001, 9001, 9001, CURRENT_DATE, '诊断', ?)
                """;
        jdbc.update(insert, "R1", 11, 1);
        jdbc.update(insert, "R2", 12, 0);
        assertThatThrownBy(() -> jdbc.update(insert, "R3", 11, 0))
                .isInstanceOf(DuplicateKeyException.class).hasMessageContaining("uk_medical_record_appointment");
        assertThat(queryInt("SELECT COUNT(*) FROM medical_record WHERE appointment_id=11")).isOne();
    }

    @Test
    void nullKeysCoexistButAUserCannotRepeatANonNullKey() throws Exception {
        String token = loginToken(mockMvc, "ituser");
        for (long pet : new long[] {FIRST_PET_ID, FIRST_PET_ID + 1}) {
            createAppointment(mockMvc, token, pet, IT_DOCTOR_ID, IT_SCHEDULE_ID, "预约");
        }
        assertThat(queryInt("SELECT COUNT(*) FROM appointment WHERE user_id=? AND idem_key IS NULL", IT_USER_ID))
                .isEqualTo(2);
        jdbc.update("UPDATE appointment SET idem_key='same' WHERE pet_id=?", FIRST_PET_ID);
        assertThatThrownBy(() -> jdbc.update("UPDATE appointment SET idem_key='same' WHERE pet_id=?", FIRST_PET_ID + 1))
                .isInstanceOf(DuplicateKeyException.class).hasMessageContaining("uk_user_idem");
    }

    @Test
    void appointmentPriceComesFromTheCurrentDoctorEvenForForgedAmounts() throws Exception {
        String token = loginToken(mockMvc, "ituser");
        jdbc.update("UPDATE doctor SET consultation_fee=123.45 WHERE id=?", IT_DOCTOR_ID);
        mockMvc.perform(post("/client/appointment").header(authHeaderName(), bearer(token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"petId":90001,"doctorId":9001,"scheduleId":9001,"symptom":"咳嗽","amount":0.01}
                                """))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.amount").value(123.45));
        assertThat(queryInt("SELECT COUNT(*) FROM appointment WHERE amount=123.45")).isOne();
    }

    @Test
    void realContainerLimitsWebSocketTextToSixteenKiB(@Autowired ServletContext servletContext) {
        var server = (ServerContainer) servletContext.getAttribute(ServerContainer.class.getName());
        assertThat(server).isNotNull();
        assertThat(server.getDefaultMaxTextMessageBufferSize()).isEqualTo(16 * 1024);
    }
}
