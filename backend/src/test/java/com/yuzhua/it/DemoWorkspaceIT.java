package com.yuzhua.it;

import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.WorkspaceRegistry;
import com.yuzhua.task.DemoExpiryTask;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.JsonNode;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

@TestPropertySource(properties = {"yuzhua.demo.enabled=true", "yuzhua.demo.capacity=3",
        "yuzhua.demo.cleanup-ms=3600000"})
class DemoWorkspaceIT extends MySqlITSupport {
    private static final String ENTER = "/demo/workspaces";
    private static final String HEADER = "X-Yuzhua-Demo";
    private static final String IDEM = "Idempotency-Key";

    @Autowired DemoExpiryTask expiry;
    @Autowired WorkspaceRegistry spaces;

    private record Visit(Cookie cookie, long id) {}

    @AfterEach
    void finishVisits() {
        jdbc.update("UPDATE demo_workspace SET expires_at=NOW() WHERE id>1");
        expiry.sweep();
        assertThat(queryInt("SELECT COUNT(*) FROM demo_workspace WHERE id>1")).isZero();
    }

    private Visit visit(String path, Cookie... cookies) throws Exception {
        var req = post(path).header(HEADER, "1").secure(true);
        if (cookies.length > 0) req.cookie(cookies);
        var result = mockMvc.perform(req).andExpect(jsonPath("$.code").value(200)).andReturn();
        assertThat(result.getResponse().getHeader("Set-Cookie")).contains("HttpOnly", "SameSite=Strict", "Secure");
        Cookie cookie = Objects.requireNonNull(result.getResponse().getCookie(WorkspaceRegistry.COOKIE));
        return new Visit(cookie, responseJson(result).path("data").path("id").asLong());
    }

    private JsonNode call(Visit v, MockHttpServletRequestBuilder request, int expected) throws Exception {
        var result = mockMvc.perform(request.cookie(v.cookie()).header(HEADER, "1").contentType(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.code").value(expected)).andReturn();
        assertThat(ClinicContext.workspaceId()).isOne();
        return responseJson(result).path("data");
    }

    private JsonNode login(Visit v, String role, long clinic) throws Exception {
        return call(v, post("/demo/session").content("{\"role\":\"" + role + "\",\"clinicId\":" + clinic + "}"), 200);
    }

    private MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder req, JsonNode session) {
        return req.header(authHeaderName(), bearer(session.path("token").asString()));
    }

    @Test
    void identityIsBoundToOneCookieEvenAfterResetAndIdleExpiry() throws Exception {
        mockMvc.perform(post(ENTER)).andExpect(jsonPath("$.code").value(403));
        mockMvc.perform(post(ENTER).header(HEADER, "1").header("Sec-Fetch-Site", "cross-site"))
                .andExpect(jsonPath("$.code").value(403));
        mockMvc.perform(get("/client/catalog/home")).andExpect(jsonPath("$.code").value(401));
        Visit a = visit(ENTER);
        Visit b = visit(ENTER);
        assertThat(call(a, post(ENTER), 200).path("id").asLong()).isEqualTo(a.id());
        String path = "/client/auth/register";
        call(a, post(path).servletPath(path).content("{}"), 403);
        long main = call(a, get("/client/catalog/clinics"), 200).get(0).path("id").asLong();
        JsonNode owner = login(a, "OWNER", main);
        call(b, post("/demo/session").content("{\"role\":\"OWNER\",\"clinicId\":" + main + "}"), 404);
        call(b, auth(get("/client/pet"), owner), 401);
        assertThat(call(a, auth(get("/client/pet"), owner), 200).size()).isEqualTo(2);
        jdbc.update("UPDATE demo_workspace SET last_active_at=NOW()-INTERVAL 1 MINUTE WHERE id=?", a.id());
        call(a, auth(get("/client/pet"), owner), 200);
        assertThat(queryInt("SELECT last_active_at>NOW()-INTERVAL 15 SECOND FROM demo_workspace WHERE id=?", a.id()))
                .isEqualTo(1);
        Visit fresh = visit("/demo/reset", a.cookie());
        assertThat(fresh.id()).isNotEqualTo(a.id());
        call(a, auth(get("/client/pet"), owner), 401);
        call(fresh, auth(get("/client/pet"), owner), 401);
        jdbc.update("UPDATE demo_workspace SET last_active_at=NOW()-INTERVAL 2 HOUR WHERE id=?", fresh.id());
        assertThat(spaces.valid(fresh.id())).isFalse();
        call(fresh, get("/client/catalog/home"), 401);
        expiry.sweep();
        assertThat(queryInt("SELECT COUNT(*) FROM doctor WHERE workspace_id IN (?,?)", a.id(), fresh.id())).isZero();
        assertThat(spaces.valid(b.id())).isTrue();
        call(b, get("/client/catalog/home"), 200);
    }

    @Test
    void quoteBindingAppointmentRecoveryAndClinicVisibility() throws Exception {
        Visit v = visit(ENTER);
        var branches = call(v, get("/client/catalog/clinics"), 200);
        assertThat(branches.size()).isEqualTo(3);
        long main = branches.get(0).path("id").asLong();
        long east = branches.get(1).path("id").asLong();
        var owner = login(v, "OWNER", main);
        var doctor = login(v, "DOCTOR", main);
        var reception = login(v, "CLINIC_ADMIN", east);
        var hq = login(v, "HQ_ADMIN", main);
        long pet = call(v, auth(get("/client/pet"), owner), 200).get(0).path("id").asLong();
        long did = doctor.path("doctorId").asLong();
        var services = call(v, get("/client/catalog/services"), 200);
        long item = services.get(0).path("id").asLong();
        var filtered = call(v, get("/client/catalog/doctors").param("date", LocalDate.now().plusDays(1).toString())
                .param("serviceItemId", String.valueOf(item)).param("period", "1")
                .param("clinicOrder", String.valueOf(east), String.valueOf(main)), 200);
        assertThat(filtered.path("records").get(0).path("clinicId").asLong()).isEqualTo(east);
        var servicePath = "/admin/clinic/{id}/services";
        call(v, auth(put(servicePath, main), reception).content("{\"itemIds\":[]}"), 403);
        call(v, auth(put(servicePath, east), reception).content("{\"itemIds\":[" + item + "]}"), 200);
        call(v, auth(put(servicePath, east), reception).content("{\"itemIds\":[-1]}"), 400);
        String slots = "/client/catalog/doctors/" + did + "/schedules";
        var slot = call(v, get(slots).param("from", LocalDate.now().plusDays(1).toString()), 200).get(3);
        String body = """
                {"doctorId":%d,"petId":%d,"scheduleId":%d,"symptom":"测试","serviceItemId":%d,
                "shareHistory":true,"conditionVersion":"%s"}
                """.formatted(did, pet, slot.path("id").asLong(), item, slot.path("conditionVersion").asString());
        String key = "demo-visit-recovery";
        var order = call(v, auth(post("/client/appointment").header(IDEM, key), owner).content(body), 200);
        var found = call(v, auth(post("/client/appointment/resolve").header(IDEM, key), owner), 200);
        assertThat(found.path("id").asLong()).isEqualTo(order.path("id").asLong());
        call(v, auth(put(servicePath, main), hq).content("{\"itemIds\":[]}"), 400);
        assertThat(call(v, auth(get("/admin/pet/page"), reception), 200).path("total").asInt()).isZero();
        assertThat(call(v, auth(get("/admin/pet/page"), hq), 200).path("total").asInt()).isEqualTo(2);
        call(v, auth(get("/admin/stats/dashboard"), reception), 200);
        String consultation = "{\"doctorId\":" + did + ",\"petId\":" + pet
                + ",\"symptom\":\"复查\",\"shareHistory\":true}";
        call(v, auth(post("/client/consult/sessions"), owner).content(consultation), 200);
        var grants = call(v, auth(get("/client/clinical-grants"), owner), 200);
        assertThat(grants.size()).isEqualTo(2);
        call(v, auth(post("/client/clinical-grants/{id}/revoke", grants.get(0).path("id").asLong()), owner), 200);
        long dept = queryInt("SELECT department_id FROM doctor WHERE id=?", did);
        String create = "{\"name\":\"新医生\",\"departmentId\":" + dept
                + ",\"clinicId\":" + main + ",\"consultationFee\":25}";
        call(v, auth(post("/admin/doctor"), reception).content(create), 403);
        call(v, auth(post("/admin/doctor"), hq).content(create), 200);
        assertThat(queryInt("SELECT COUNT(*) FROM doctor WHERE workspace_id=? AND clinic_id=?", v.id(), main)).isEqualTo(2);
    }

    @Test
    void capacityIsAtomicAcrossConcurrentVisitors() throws Exception {
        CountDownLatch start = new CountDownLatch(1);
        try (var threads = Executors.newFixedThreadPool(6)) {
            List<Future<Integer>> results = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                results.add(threads.submit(() -> {
                    start.await();
                    return responseJson(mockMvc.perform(post(ENTER).header(HEADER, "1")).andReturn()).path("code").asInt();
                }));
            }
            start.countDown();
            List<Integer> codes = new ArrayList<>();
            for (var result : results) codes.add(result.get(30, TimeUnit.SECONDS));
            assertThat(codes).containsExactlyInAnyOrder(200, 200, 200, 429, 429, 429);
            assertThat(queryInt("SELECT COUNT(*) FROM demo_workspace WHERE state='ACTIVE'")).isEqualTo(3);
        }
    }
}
