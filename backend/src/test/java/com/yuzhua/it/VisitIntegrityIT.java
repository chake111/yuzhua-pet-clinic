package com.yuzhua.it;

import com.yuzhua.common.BizException;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.UserContext;
import com.yuzhua.service.AppointmentService;
import com.yuzhua.service.PetService;
import com.yuzhua.service.WorkspaceCleanup;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

class VisitIntegrityIT extends MySqlITSupport {
    @Autowired private AppointmentService appointments;
    @Autowired private PetService pets;
    @Autowired private WorkspaceCleanup cleanup;

    @Test
    void closingSpaceKeepsInProgressReceiptUntilItsOnlyRefundCompletes() throws Exception {
        String token = loginToken(mockMvc, "ituser");
        long order = createAppointment(mockMvc, token, FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID, "症状")
                .path("data").path("id").asLong();
        jdbc.update("INSERT INTO demo_workspace(id,state,expires_at) VALUES(7501,'CLOSING',NOW())");
        jdbc.update("UPDATE appointment SET workspace_id=7501,status=1,pay_status=1,settled_pay_no='P7501' WHERE id=?", order);
        jdbc.update("UPDATE doctor_schedule SET workspace_id=7501 WHERE id=?", IT_SCHEDULE_ID);
        jdbc.update("""
                INSERT INTO payment_order(pay_no,workspace_id,clinic_id,appointment_id,user_id,amount,channel,status,expires_at,paid_at)
                SELECT 'P7501',workspace_id,clinic_id,id,user_id,30,'MOCK','PAID',NOW(),NOW() FROM appointment WHERE id=?
                """, order);
        cleanup.reconcile(7501L);
        cleanup.reconcile(7501L);
        assertThat(queryInt("SELECT status FROM appointment WHERE id=?", order)).isEqualTo(3);
        assertThat(queryInt("SELECT COUNT(*) FROM refund_order WHERE pay_no='P7501' AND status='PENDING'")).isOne();
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=?", IT_SCHEDULE_ID)).isEqualTo(20);
        jdbc.update("UPDATE refund_order SET status='REFUNDED' WHERE pay_no='P7501'");
        cleanup.reconcile(7501L);
        assertThat(queryInt("SELECT COUNT(*) FROM demo_workspace WHERE id=7501")).isZero();
        assertThat(queryInt("SELECT COUNT(*) FROM payment_order WHERE workspace_id=7501")).isZero();
        assertThat(queryInt("SELECT COUNT(*) FROM demo_workspace WHERE id=1")).isOne();
    }

    @Test
    void paidVisitKeepsItsPetAndNameUntilCancelled() throws Exception {
        String token = loginToken(mockMvc, "ituser");
        long order = createAppointment(mockMvc, token, FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID, "症状")
                .path("data").path("id").asLong();
        mockMvc.perform(post("/client/appointment/{id}/pay", order).header(authHeaderName(), bearer(token)))
                .andExpect(jsonPath("$.code").value(200));
        mockMvc.perform(delete("/client/pet/{id}", FIRST_PET_ID).header(authHeaderName(), bearer(token)))
                .andExpect(jsonPath("$.code").value(400));
        String admin = loginAdminToken(mockMvc, "itadmin");
        mockMvc.perform(delete("/admin/pet/{id}", FIRST_PET_ID).header(authHeaderName(), bearer(admin)))
                .andExpect(jsonPath("$.code").value(400));
        String original = queryString("SELECT name FROM pet WHERE id=?", FIRST_PET_ID);
        jdbc.update("UPDATE pet SET name='新名字' WHERE id=?", FIRST_PET_ID);
        mockMvc.perform(get("/client/appointment/{id}", order).header(authHeaderName(), bearer(token)))
                .andExpect(jsonPath("$.data.petName").value(original));
        mockMvc.perform(post("/client/appointment/{id}/cancel", order).header(authHeaderName(), bearer(token)))
                .andExpect(jsonPath("$.code").value(200));
        mockMvc.perform(delete("/client/pet/{id}", FIRST_PET_ID).header(authHeaderName(), bearer(token)))
                .andExpect(jsonPath("$.code").value(200));
    }

    @Test
    void petArchiveAndBookingCannotBothWin() throws Exception {
        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var create = executor.submit(() -> race(start, () -> appointments.create(appointmentForm(FIRST_PET_ID))));
            var remove = executor.submit(() -> race(start, () -> pets.remove(FIRST_PET_ID)));
            start.countDown();
            assertThat(create.get(10, TimeUnit.SECONDS)).isNotEqualTo(remove.get(10, TimeUnit.SECONDS));
        }
        assertThat(queryInt("SELECT COUNT(*) FROM appointment a JOIN pet p ON a.pet_id=p.id "
                + "WHERE p.deleted=1 AND a.status IN (0,1)")).isZero();
    }

    @Test
    void historyRequiresThisVisitAndAuditsReadsUntilRevocation() throws Exception {
        String owner = loginToken(mockMvc, "ituser");
        jdbc.update("INSERT INTO admin_user(username,password,real_name,role,doctor_id,clinic_id) "
                + "VALUES('gp',?,'全科医生','DOCTOR',9001,1)", SEED_PASSWORD_HASH);
        String doctor = loginAdminToken(mockMvc, "gp");
        var result = mockMvc.perform(post("/client/appointment").header(authHeaderName(), bearer(owner))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"doctorId":9001,"scheduleId":9001,"petId":90001,"symptom":"复诊","shareHistory":true}
                        """)).andExpect(jsonPath("$.code").value(200)).andReturn();
        long id = responseJson(result).path("data").path("id").asLong();
        jdbc.update("""
                INSERT INTO medical_record (clinic_id,record_no,appointment_id,user_id,pet_id,doctor_id,department_id,visit_date,diagnosis)
                VALUES (2,'OLD',8000,9001,90001,8000,9001,CURDATE(),'既往诊疗')
                """);
        jdbc.update("UPDATE appointment SET status=1,accept_time=NOW(),checked_in_at=NOW(),pay_status=1 WHERE id=?", id);
        history(doctor, id, 1);
        assertThat(queryInt("SELECT COUNT(*) FROM clinical_access_log")).isOne();
        jdbc.update("UPDATE appointment SET accept_time=NOW()-INTERVAL 24 HOUR WHERE id=?", id);
        history(doctor, id, 0);
        jdbc.update("UPDATE appointment SET accept_time=NOW() WHERE id=?", id);
        int grant = queryInt("SELECT id FROM clinical_access_grant WHERE appointment_id=?", id);
        mockMvc.perform(post("/client/clinical-grants/{id}/revoke", grant).header(authHeaderName(), bearer(owner)))
                .andExpect(jsonPath("$.code").value(200));
        history(doctor, id, 0);
        assertThat(queryInt("SELECT COUNT(*) FROM clinical_access_log")).isOne();
    }

    private void history(String doctor, long appointmentId, int expected) throws Exception {
        mockMvc.perform(get("/admin/record/pet/90001").param("appointmentId", String.valueOf(appointmentId))
                .header(authHeaderName(), bearer(doctor)))
                .andExpect(jsonPath("$.code").value(200)).andExpect(jsonPath("$.data.total").value(expected));
    }

    private static boolean race(CountDownLatch start, Runnable operation) throws InterruptedException {
        start.await();
        UserContext.set(clientUser());
        try {
            operation.run();
            return true;
        } catch (BizException refused) {
            return false;
        } finally {
            UserContext.clear();
            ClinicContext.clear();
        }
    }

    @Test
    void staleQuoteAndOverlappingDoctorsConsumeNoSecondSlot() throws Exception {
        String token = loginToken(mockMvc, "ituser");
        jdbc.update("INSERT INTO doctor(id,name,department_id,consultation_fee) VALUES (9002,'乙医生',9001,60)");
        seedDoctorAccount(9002);
        jdbc.update("""
                INSERT INTO doctor_schedule (id,doctor_id,work_date,period,start_time,end_time)
                SELECT 9002,9002,work_date,period,'18:30','22:00' FROM doctor_schedule WHERE id=9001
                """);
        var slots = mockMvc.perform(get("/client/catalog/doctors/9001/schedules"))
                .andExpect(jsonPath("$.code").value(200)).andReturn();
        String version = responseJson(slots).path("data").get(0).path("conditionVersion").asText();
        assertThat(version).hasSize(64);
        jdbc.update("UPDATE doctor SET consultation_fee=100 WHERE id=9001");
        mockMvc.perform(post("/client/appointment").header(authHeaderName(), bearer(token))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"doctorId":9001,"scheduleId":9001,"petId":90001,"symptom":"症状","conditionVersion":"%s"}
                        """.formatted(version))).andExpect(jsonPath("$.code").value(400));
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=9001")).isEqualTo(20);
        createAppointment(mockMvc, token, FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID, "症状");
        mockMvc.perform(post("/client/appointment").header(authHeaderName(), bearer(token))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"doctorId":9002,"scheduleId":9002,"petId":90001,"symptom":"第二次提交"}
                        """)).andExpect(jsonPath("$.code").value(400));
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=9002")).isEqualTo(20);
    }
}
