package com.yuzhua.it;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.ResultActions;

import java.time.LocalDate;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

class ClinicUxIT extends MySqlITSupport {

    private ResultActions read(String path, String token) throws Exception {
        return mockMvc.perform(get(path).header(authHeaderName(), bearer(token)));
    }

    @Test
    void ratingUsesPublicReviewsBeforePaginationAndExcludesUnratedDefaults() throws Exception {
        jdbc.update("UPDATE doctor SET rating=5.0,review_count=0 WHERE id=?", IT_DOCTOR_ID);
        jdbc.update("INSERT INTO doctor (id, name, department_id, consultation_fee, status, rating, review_count) "
                + "VALUES (9002, '已评价医生', 9001, 10, 1, 2.0, 1)");
        seedDoctorAccount(9002);
        mockMvc.perform(get("/client/catalog/doctors?sort=rating&pageSize=1"))
                .andExpect(jsonPath("$.data.records[0].id").value(9002));
        jdbc.update("UPDATE doctor SET rating=5.0,review_count=0 WHERE id=9002");
        mockMvc.perform(get("/client/catalog/doctors?sort=rating&pageSize=1"))
                .andExpect(jsonPath("$.data.records[0].id").value(IT_DOCTOR_ID));
    }

    @Test
    void catalogFiltersBeforePagingAndCountsRemainingSlots() throws Exception {
        jdbc.update("UPDATE doctor SET online_status = 1 WHERE id = ?", IT_DOCTOR_ID);
        jdbc.update("INSERT INTO doctor (id, name, department_id, consultation_fee, status) "
                + "VALUES (9002, '其他医生', 9001, 10, 1)");
        seedDoctorAccount(9002);
        mockMvc.perform(get("/client/catalog/doctors?onlineOnly=true&hasSlots=true&sort=fee_asc&pageSize=1"))
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.records[0].id").value(IT_DOCTOR_ID))
                .andExpect(jsonPath("$.data.records[0].nextSlotRemain").value(20))
                .andExpect(jsonPath("$.data.records[0].bookableRemain").value(20));
        mockMvc.perform(get("/client/catalog/doctors?sort=fee_asc&pageSize=1"))
                .andExpect(jsonPath("$.data.records[0].id").value(9002));
        jdbc.update("UPDATE doctor_schedule SET remain_num = 0 WHERE id = ?", IT_SCHEDULE_ID);
        mockMvc.perform(get("/client/catalog/doctors?hasSlots=true")).andExpect(jsonPath("$.data.total").value(0));
    }

    @Test
    void selectedDateBeyondThisWeekShowsTheMatchingSlotOnTheDoctorCard() throws Exception {
        var later = LocalDate.now().plusDays(12);
        jdbc.update("UPDATE doctor_schedule SET work_date=? WHERE id=?", later, IT_SCHEDULE_ID);
        mockMvc.perform(get("/client/catalog/doctors?hasSlots=true"))
                .andExpect(jsonPath("$.data.total").value(0));
        mockMvc.perform(get("/client/catalog/doctors?date={day}&period=3&hasSlots=true", later))
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.records[0].nextSlotDate").value(later.toString()))
                .andExpect(jsonPath("$.data.records[0].nextSlotRemain").value(20))
                .andExpect(jsonPath("$.data.records[0].bookableRemain").value(20));
        mockMvc.perform(get("/client/catalog/doctors?date={day}&period=1", later))
                .andExpect(jsonPath("$.data.total").value(0));
    }

    @Test
    void sessionScopeEndsAtModerationOrClosure() throws Exception {
        jdbc.update("INSERT INTO admin_user (id, username, password, real_name, role, doctor_id, status, token_version) "
                        + "VALUES (9002, 'itdoc', ?, 'IT医生账号', 'DOCTOR', ?, 1, 1)", SEED_PASSWORD_HASH, IT_DOCTOR_ID);
        jdbc.update("INSERT INTO consult_session (id, user_id, doctor_id, pet_id, symptom, status, moderate_status) "
                        + "VALUES (42, ?, ?, ?, '测试', 1, 0)", IT_USER_ID, IT_DOCTOR_ID, FIRST_PET_ID);
        String doctor = loginAdminToken(mockMvc, "itdoc");
        String clinical = "/admin/pet/90001/clinical?sessionId=42";
        String history = "/admin/record/pet/90001?sessionId=42";
        read(clinical, doctor).andExpect(jsonPath("$.data.id").value(FIRST_PET_ID))
                .andExpect(jsonPath("$.data.userId").doesNotExist());
        read(history, doctor).andExpect(jsonPath("$.data.total").value(0));
        read("/admin/pet/90002/clinical?sessionId=42", doctor).andExpect(jsonPath("$.code").value(403));
        jdbc.update("UPDATE consult_session SET moderate_status = 1 WHERE id = 42");
        read(history, doctor).andExpect(jsonPath("$.code").value(403));
        jdbc.update("UPDATE consult_session SET moderate_status = 0, status = 2 WHERE id = 42");
        read(clinical, doctor).andExpect(jsonPath("$.code").value(403));
        read(history, doctor).andExpect(jsonPath("$.code").value(403));
    }

    @Test
    void ownerIncrementalHistoryAndAdminFilters() throws Exception {
        jdbc.update("INSERT INTO consult_session (id, user_id, doctor_id, pet_id, symptom, status, moderate_status) "
                        + "VALUES (43, ?, ?, ?, '测试', 1, 0)", IT_USER_ID, IT_DOCTOR_ID, FIRST_PET_ID);
        for (int id = 1; id <= 5; id++) {
            jdbc.update("INSERT INTO consult_message (id, session_id, sender_id, sender_role, content, hidden) "
                    + "VALUES (?, 43, ?, 'USER', '测试消息', ?)", id, IT_USER_ID, id == 3 ? 1 : 0);
        }
        String owner = loginToken(mockMvc, "ituser");
        String messages = "/client/consult/43/messages?afterId=1";
        read(messages + "&pageSize=2", owner).andExpect(jsonPath("$.data.total").value(3))
                .andExpect(jsonPath("$.data.records[0].id").value(2))
                .andExpect(jsonPath("$.data.records[1].id").value(4));
        read(messages + "&beforeId=4", owner).andExpect(jsonPath("$.code").value(400));
        read("/client/record/page?petId=90001", owner).andExpect(jsonPath("$.data.total").value(0));
        String admin = loginAdminToken(mockMvc, "itadmin");
        read("/admin/appointment/page?keyword=it", admin).andExpect(jsonPath("$.data.total").value(0));
        read("/admin/review/page?replied=false", admin).andExpect(jsonPath("$.data.total").value(0));
    }
}
