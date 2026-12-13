package com.yuzhua.it;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

class ClinicReceptionIT extends MySqlITSupport {
    @Test
    void receptionCanCheckAppointmentsWithoutClinicalContentAcrossNestedResponses() throws Exception {
        jdbc.update("""
                INSERT INTO admin_user(id, username, password, real_name, role, clinic_id)
                VALUES(9002,'itfront',?,'测试前台','ADMIN',1)
                """, SEED_PASSWORD_HASH);
        String reception = loginAdminToken(mockMvc, "itfront");
        String owner = loginToken(mockMvc, "ituser");
        long id = createAppointment(mockMvc, owner, FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID,
                "私有病情").path("data").path("id").asLong();
        jdbc.update("UPDATE appointment SET images='/api/uploads/private.gif' WHERE id=?", id);
        jdbc.update("UPDATE pet SET allergy='私有过敏',medical_history='私有病史',avatar='/api/uploads/private.gif'"
                + " WHERE id=?", FIRST_PET_ID);

        for (String path : List.of("/admin/appointment/" + id, "/admin/appointment/page",
                "/admin/user/" + IT_USER_ID, "/admin/pet/page")) {
            JsonNode response = fetch(path, reception);
            assertThat(response.path("code").asInt()).as(path).isEqualTo(200);
            assertThat(response.toString()).as(path).contains("IT宠物1").doesNotContain("私有", "private.gif");
        }
        assertThat(fetch("/admin/appointment/" + id, reception).path("data").path("userPhone").asString())
                .isEqualTo("13900009001");
        for (String path : List.of("/admin/consult/page", "/admin/consult/1/messages", "/admin/record/page",
                "/admin/record/appointment/" + id, "/admin/record/1", "/admin/record/pet/" + FIRST_PET_ID)) {
            assertThat(fetch(path, reception).path("code").asInt()).as(path).isEqualTo(403);
        }
        String hq = loginAdminToken(mockMvc, "itadmin");
        assertThat(fetch("/admin/appointment/" + id, hq).toString()).contains("私有病情", "private.gif");
        assertThat(fetch("/admin/record/page", hq).path("code").asInt()).isEqualTo(200);
        jdbc.update("UPDATE appointment SET clinic_id=2 WHERE id=?", id);
        assertThat(fetch("/admin/appointment/" + id, reception).path("code").asInt()).isEqualTo(404);
    }

    private JsonNode fetch(String path, String token) throws Exception {
        return responseJson(mockMvc.perform(get(path).header(authHeaderName(), bearer(token))).andReturn());
    }
}
