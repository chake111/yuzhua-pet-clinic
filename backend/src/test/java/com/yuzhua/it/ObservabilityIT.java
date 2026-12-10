package com.yuzhua.it;

import com.yuzhua.common.EmptyResult;
import com.yuzhua.contract.OpenApiContractTest;
import io.swagger.v3.oas.annotations.Hidden;
import org.junit.jupiter.api.Test;
import org.springframework.boot.micrometer.metrics.test.autoconfigure.AutoConfigureMetrics;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 可观测性端点集成测试：真实 Tomcat + 真实 MySQL。
 *
 * <p>健康分组、Prometheus registry 和指标标签都是 Spring 上下文装配后才生效的配置，
 * 单元测试覆盖不到；这里直接走 HTTP，确认 /api 上下文下的端点和实际输出。
 *
 * <p>Spring Boot 测试上下文默认把 management.defaults.metrics.export.enabled 设为 false，
 * 不加 @AutoConfigureMetrics 时连 PrometheusMeterRegistry 都不会创建，端点必然 404。
 */
@AutoConfigureMetrics
@Import(ObservabilityIT.FailureConfig.class)
class ObservabilityIT extends MySqlITSupport {

    @LocalServerPort
    private int port;

    private RestTestClient rest() {
        return RestTestClient.bindToServer()
                .baseUrl("http://localhost:" + port + "/api")
                .build();
    }

    @Test
    void uncaughtFailureIsRecordedAsHttp500() throws Exception {
        String token = loginToken(mockMvc, "ituser");
        rest().get().uri("/client/__test/boom")
                .header(authHeaderName(), bearer(token))
                .exchange()
                .expectStatus().is5xxServerError()
                .expectBody()
                .jsonPath("$.code").isEqualTo(500);
        String metrics = rest().get().uri("/actuator/prometheus").exchange()
                .expectStatus().isOk().expectBody(String.class).returnResult().getResponseBody();
        assertThat(metrics).containsPattern(
                "http_server_requests_seconds_count\\{[^\\n]*status=\"500\"[^\\n]*uri=\"/client/__test/boom\"[^\\n]*");
    }

    @TestConfiguration
    @Import(FailureController.class)
    static class FailureConfig {
    }

    @Hidden
    @RestController
    static class FailureController {
        @GetMapping("/client/__test/boom")
        public EmptyResult boom() {
            throw new IllegalStateException("controlled observability test failure");
        }
    }

    @Test
    void readinessAndLivenessAreUpWithDatabase() {
        String readiness = rest().get().uri("/actuator/health/readiness")
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class)
                .returnResult().getResponseBody();
        assertThat(readiness).contains("\"status\":\"UP\"");

        String liveness = rest().get().uri("/actuator/health/liveness")
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class)
                .returnResult().getResponseBody();
        assertThat(liveness).contains("\"status\":\"UP\"");
    }

    @Test
    void prometheusExposesHttpServerRequestsWithApplicationTag() throws Exception {
        // 先制造一次真实请求；空闲实例不会凭空出现 http.server.requests
        String home = rest().get().uri("/client/catalog/home")
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class)
                .returnResult().getResponseBody();
        // 本项目的 404 也是 HTTP 200 + body.code，必须看 code 才能确认真的打到了接口
        assertThat(home).contains("\"code\":200");

        String prometheus = rest().get().uri("/actuator/prometheus")
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class)
                .returnResult().getResponseBody();
        assertThat(prometheus)
                .contains("http_server_requests_seconds_count")
                .contains("http_server_requests_seconds_bucket")
                .contains("application=\"yuzhua-server\"")
                .contains("client/catalog/home");

        // metrics 端点是暴露配置的一部分；p95 的分位数由 Prometheus _bucket 负责，
        // /actuator/metrics 只返回 count/total/max，这里只确认端点与 meter 可用。
        String metrics = rest().get().uri("/actuator/metrics/http.server.requests?tag=uri:/client/catalog/home")
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class)
                .returnResult().getResponseBody();
        assertThat(metrics)
                .contains("\"name\":\"http.server.requests\"")
                .contains("\"statistic\":\"COUNT\"");

        String apiDocs = rest().get().uri("/v3/api-docs/1-用户端")
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class)
                .returnResult().getResponseBody();
        assertThat(apiDocs)
                .contains("\"openapi\":\"3.1.0\"")
                .contains("/client/catalog/home");

        String fullApiDocs = rest().get().uri("/v3/api-docs")
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class)
                .returnResult().getResponseBody();
        JsonMapper pretty = JsonMapper.builder().enable(SerializationFeature.INDENT_OUTPUT).build();
        String actualCanonical = OpenApiContractTest.toCanonicalLfJson(pretty, objectMapper.readTree(fullApiDocs));
        String committed = Files.readString(OpenApiContractTest.resolveContractPath(), StandardCharsets.UTF_8);
        assertThat(actualCanonical).isEqualTo(committed);
    }

    @Test
    void publicCatalogAllowsAnonymousAndUnknownAdminPathReturnsBusiness404() throws Exception {
        String home = rest().get().uri("/client/catalog/home")
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class)
                .returnResult().getResponseBody();
        assertThat(home).contains("\"code\":200");

        rest().get().uri("/admin/nonexistent").exchange()
                .expectStatus().isOk().expectBody().jsonPath("$.code").isEqualTo(404);
        rest().get().uri("/admin/stats/dashboard").exchange()
                .expectStatus().isOk().expectBody().jsonPath("$.code").isEqualTo(401);

        String adminToken = loginAdminToken(mockMvc, "itadmin");
        String notFound = rest().get().uri("/admin/nonexistent")
                .header(authHeaderName(), bearer(adminToken))
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class)
                .returnResult().getResponseBody();
        assertThat(notFound).contains("\"code\":404");

        String clientToken = loginToken(mockMvc, "ituser");
        createAppointment(mockMvc, clientToken, 90001L, IT_DOCTOR_ID, IT_SCHEDULE_ID,
                "IT 统计测试", "obs-dashboard-check-1");
        jdbc.update("UPDATE appointment SET appointment_date = CURDATE(), status = 2, pay_status = 1 "
                + "WHERE idem_key = ?", "obs-dashboard-check-1");

        String dashboard = rest().get().uri("/admin/stats/dashboard?days=7")
                .header(authHeaderName(), bearer(adminToken))
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class)
                .returnResult().getResponseBody();
        assertThat(dashboard)
                .contains("\"code\":200")
                .contains("\"statusDist\"")
                .contains("\"deptDist\"")
                .contains("IT内科")
                .contains("IT医生");

        String schedules = rest().get().uri("/admin/schedule/page?pageNum=1&pageSize=5")
                .header(authHeaderName(), bearer(adminToken))
                .exchange()
                .expectStatus().isOk()
                .expectBody(String.class)
                .returnResult().getResponseBody();
        assertThat(schedules)
                .contains("\"code\":200")
                .contains("\"doctorName\":\"IT医生\"");
    }
}
