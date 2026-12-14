package com.yuzhua.it;

import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.JwtUtils;
import com.yuzhua.service.ShowcaseService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.JsonNode;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

@TestPropertySource(properties = {"YUZHUA_SHOWCASE_ENABLED=true", "MOCK_GATEWAY_URL=http://localhost",
        "MOCK_GATEWAY_SECRET=test-only-showcase-secret-0123456789", "yuzhua.payment.enabled=true"})
class ShowcaseIT extends MySqlITSupport {
    @Autowired private ShowcaseService showcase;
    @Autowired private JwtUtils jwt;
    @Autowired private com.yuzhua.task.ShowcaseCleanupTask cleanup;

    @Test
    void fourRolesShareOnlyTheCurrentSamples() throws Exception {
        String owner = login("USER");
        String doctor = login("DOCTOR");
        String desk = login("RECEPTION");
        String hq = login("ADMIN");
        var principal = jwt.parse(owner);
        long id = principal.getWorkspaceId();
        assertThat(id).isGreaterThan(1);
        assertThat(principal.getExpiresAt()).isBeforeOrEqualTo(Instant.now().plusSeconds(1800));
        assertThat(jwt.parse(doctor).getClinicId()).isNotNull().isEqualTo(jwt.parse(desk).getClinicId());
        assertThat(jwt.parse(hq).isPlatformAdmin()).isTrue();
        assertThat(jwt.parse(hq).getWorkspaceId()).isEqualTo(id);
        assertThat(ClinicContext.workspaceId()).isOne();
        assertThat(call(get("/client/catalog/home"), owner, 200).toString()).contains("赵启铭").doesNotContain("IT医生");
        assertThat(call(get("/client/pet"), owner, 200).toString()).contains("奶糖");
        assertThat(call(get("/admin/user/page"), hq, 200).toString()).contains("林小满").doesNotContain("ituser");
        call(get("/admin/stats/dashboard"), hq, 200);
        call(get("/admin/appointment/page"), desk, 200);
        call(get("/admin/appointment/page"), doctor, 200);
        call(put("/admin/auth/password"), doctor, 403);
        call(put("/client/auth/profile"), owner, 403);
        call(post("/admin/doctor"), hq, 403);
        call(post("/common/upload/presign"), owner, 403);
        call(get("/admin/stats/dashboard"), owner, 403);
        String ordinary = loginToken(mockMvc, "ituser");
        assertThat(call(get("/client/catalog/home"), ordinary, 200).toString()).doesNotContain("赵启铭");
        assertThat(call(get("/client/pet"), ordinary, 200).toString()).doesNotContain("奶糖");
        Long appointment = jdbc.queryForObject("SELECT id FROM appointment WHERE workspace_id=?", Long.class, id);
        call(post("/admin/appointment/" + appointment + "/accept"), doctor, 200);
        jdbc.update("UPDATE demo_workspace SET expires_at=NOW()-INTERVAL 10 MINUTE WHERE id=?", id);
        call(get("/client/pet"), owner, 401);
        call(get("/client/catalog/home"), owner, 401);
        String next = login("USER");
        assertThat(jwt.parse(next).getWorkspaceId()).isNotEqualTo(id);
        cleanup.removeExpiredSamples();
        assertThat(jdbc.queryForList("SELECT id FROM sys_user WHERE workspace_id=?", id)).isEmpty();
        assertThat(jdbc.queryForList("SELECT id FROM appointment WHERE workspace_id=?", id)).isEmpty();
        call(get("/client/pet"), next, 200);
        call(get("/client/pet"), ordinary, 200);
        jdbc.update("UPDATE demo_workspace SET expires_at=NOW()-INTERVAL 10 MINUTE WHERE id=?", jwt.parse(next).getWorkspaceId());
        showcase.purgeExpired();
    }

    private String login(String role) throws Exception {
        return responseJson(mockMvc.perform(post("/common/demo/{role}/login", role))
                .andExpect(jsonPath("$.code").value(200)).andReturn()).path("data").path("token").asString();
    }

    private JsonNode call(MockHttpServletRequestBuilder request, String token, int code) throws Exception {
        return responseJson(mockMvc.perform(request.header(authHeaderName(), bearer(token)))
                .andExpect(jsonPath("$.code").value(code)).andReturn()).path("data");
    }
}
