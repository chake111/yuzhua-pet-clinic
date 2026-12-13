package com.yuzhua.contract;

import com.yuzhua.config.WebMvcConfig;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.props.AppProperties;
import com.yuzhua.security.AccountGuard;
import com.yuzhua.security.AuthInterceptor;
import com.yuzhua.security.JwtUtils;
import com.yuzhua.security.LoginUser;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.servlet.HandlerExecutionChain;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import org.springframework.web.util.ServletRequestPathUtils;
import tools.jackson.databind.ObjectMapper;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@Tag("meta")
@SpringBootTest(classes = EndpointAuthMatrixTest.MvcConfig.class, properties = {
        "yuzhua.jwt.secret=endpoint-auth-matrix-test-secret-key",
        "server.servlet.context-path=/api",
        "management.endpoint.health.group.readiness.include=readinessState"
})
class EndpointAuthMatrixTest {

    private static final String MATRIX = """
            GET /admin/appointment/page STAFF_ANY
            GET /admin/appointment/follow-ups ADMIN_ONLY
            POST /admin/appointment/{id}/follow-up ADMIN_ONLY
            GET /admin/appointment/refunds ADMIN_ONLY
            POST /admin/appointment/{id}/refunds/{number}/recheck ADMIN_ONLY
            GET /admin/appointment/{id} STAFF_ANY
            POST /admin/appointment/{id}/accept DOCTOR_ONLY
            POST /admin/appointment/{id}/cancel STAFF_ANY
            POST /admin/appointment/{id}/finish DOCTOR_ONLY
            POST /admin/auth/login PUBLIC_MUTATION
            PUT /admin/auth/password STAFF_ANY
            GET /admin/auth/profile STAFF_ANY
            PATCH /admin/consult/message/{msgId}/hidden ADMIN_ONLY
            GET /admin/consult/page ADMIN_ONLY
            GET /admin/consult/sessions DOCTOR_ONLY
            GET /admin/consult/sessions/{id} DOCTOR_ONLY
            GET /admin/consult/unread DOCTOR_ONLY
            POST /admin/consult/{id}/accept DOCTOR_ONLY
            POST /admin/consult/{id}/close DOCTOR_ONLY
            GET /admin/consult/{id}/messages STAFF_ANY
            PATCH /admin/consult/{id}/moderate ADMIN_ONLY
            POST /admin/department ADMIN_ONLY
            GET /admin/department/list STAFF_ANY
            GET /admin/department/page STAFF_ANY
            DELETE /admin/department/{id} ADMIN_ONLY
            PUT /admin/department/{id} ADMIN_ONLY
            PATCH /admin/department/{id}/status ADMIN_ONLY
            POST /admin/doctor ADMIN_ONLY
            GET /admin/doctor/page STAFF_ANY
            DELETE /admin/doctor/{id} ADMIN_ONLY
            GET /admin/doctor/{id} ADMIN_ONLY
            PUT /admin/doctor/{id} ADMIN_ONLY
            PUT /admin/doctor/{id}/refresh-stats ADMIN_ONLY
            PATCH /admin/doctor/{id}/status ADMIN_ONLY
            POST /admin/notice ADMIN_ONLY
            GET /admin/notice/page ADMIN_ONLY
            DELETE /admin/notice/{id} ADMIN_ONLY
            GET /admin/notice/{id} ADMIN_ONLY
            PUT /admin/notice/{id} ADMIN_ONLY
            PATCH /admin/notice/{id}/status ADMIN_ONLY
            GET /admin/pet/page ADMIN_ONLY
            GET /admin/pet/{id}/clinical STAFF_ANY
            GET /admin/record/pet/{petId} STAFF_ANY
            DELETE /admin/pet/{id} ADMIN_ONLY
            PUT /admin/pet/{id} ADMIN_ONLY
            GET /admin/record/appointment/{appointmentId} STAFF_ANY
            POST /admin/record/appointment/{appointmentId} DOCTOR_ONLY
            GET /admin/record/page STAFF_ANY
            GET /admin/record/{id} STAFF_ANY
            GET /admin/review/page STAFF_ANY
            POST /admin/review/{id}/reply STAFF_ANY
            PATCH /admin/review/{id}/status ADMIN_ONLY
            POST /admin/schedule ADMIN_ONLY
            POST /admin/schedule/batch ADMIN_ONLY
            GET /admin/schedule/page STAFF_ANY
            DELETE /admin/schedule/{id} ADMIN_ONLY
            PUT /admin/schedule/{id} ADMIN_ONLY
            PUT /admin/schedule/{id}/resume ADMIN_ONLY
            PUT /admin/schedule/{id}/stop ADMIN_ONLY
            GET /admin/stats/dashboard STAFF_ANY
            GET /admin/user/page ADMIN_ONLY
            GET /admin/user/{id} ADMIN_ONLY
            PATCH /admin/user/{id}/status ADMIN_ONLY
            POST /client/appointment CLIENT_ONLY
            GET /client/appointment/page CLIENT_ONLY
            GET /client/appointment/{id} CLIENT_ONLY
            POST /client/appointment/{id}/cancel CLIENT_ONLY
            POST /client/appointment/{id}/pay CLIENT_ONLY
            GET /client/appointment/{id}/record CLIENT_ONLY
            POST /client/auth/login PUBLIC_MUTATION
            PUT /client/auth/password CLIENT_ONLY
            GET /client/auth/profile CLIENT_ONLY
            PUT /client/auth/profile CLIENT_ONLY
            POST /client/auth/register PUBLIC_MUTATION
            GET /client/catalog/departments PUBLIC
            GET /client/catalog/doctors PUBLIC
            GET /client/catalog/doctors/{id} PUBLIC
            GET /client/catalog/doctors/{id}/reviews PUBLIC
            GET /client/catalog/doctors/{id}/schedules PUBLIC
            GET /client/catalog/home PUBLIC
            GET /client/catalog/notices PUBLIC
            GET /client/catalog/notices/{id} PUBLIC
            GET /client/consult/sessions CLIENT_ONLY
            POST /client/consult/sessions CLIENT_ONLY
            GET /client/consult/sessions/{id} CLIENT_ONLY
            GET /client/consult/unread CLIENT_ONLY
            POST /client/consult/{id}/close CLIENT_ONLY
            GET /client/consult/{id}/messages CLIENT_ONLY
            GET /client/pet CLIENT_ONLY
            POST /client/pet CLIENT_ONLY
            DELETE /client/pet/{id} CLIENT_ONLY
            PUT /client/pet/{id} CLIENT_ONLY
            GET /client/record/page CLIENT_ONLY
            GET /client/record/{id} CLIENT_ONLY
            POST /client/review CLIENT_ONLY
            POST /admin/appointment/{id}/check-in STAFF_ANY
            PUT /admin/clinic/{id}/services ADMIN_ONLY
            GET /admin/consult/referral/{appointmentId}/summary DOCTOR_ONLY
            POST /admin/schedule/{id}/cancel-clinic ADMIN_ONLY
            POST /client/appointment/resolve CLIENT_ONLY
            GET /client/catalog/clinics PUBLIC
            GET /client/catalog/services PUBLIC
            GET /client/clinical-grants CLIENT_ONLY
            POST /client/clinical-grants/{id}/revoke CLIENT_ONLY
            POST /client/consult/referral/{id}/revoke CLIENT_ONLY
            GET /common/files/{id}/access PUBLIC
            POST /common/upload/confirm ANY_AUTHENTICATED
            POST /common/upload/presign ANY_AUTHENTICATED
            POST /client/payments CLIENT_ONLY
            GET /client/payments/{payNo} CLIENT_ONLY
            POST /payment/callback/{channel} PUBLIC_MUTATION
            POST /demo/reset PUBLIC_MUTATION
            POST /demo/session PUBLIC_MUTATION
            POST /demo/workspaces PUBLIC_MUTATION
            POST /common/upload ANY_AUTHENTICATED
            """;

    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    private RequestMappingHandlerMapping mappings;

    @Autowired
    private AppProperties props;

    @Autowired
    private JwtUtils jwt;

    @Autowired
    private ObjectMapper mapper;

    @Test
    void everyControllerOperationMatchesDeclaredPolicy() throws Exception {
        List<String> registered = new ArrayList<>();
        mappings.getHandlerMethods().forEach((mapping, handler) -> {
            if (handler.getBeanType().getPackageName().startsWith("com.yuzhua.controller")) {
                assertThat(mapping.getMethodsCondition().getMethods()).as("%s", mapping).isNotEmpty();
                mapping.getPatternValues().forEach(path -> mapping.getMethodsCondition().getMethods()
                        .forEach(method -> registered.add(method.name() + " " + path)));
            }
        });
        List<String> expected = MATRIX.lines().toList();
        assertThat(expected).hasSize(115);
        assertThat(registered).containsExactlyInAnyOrderElementsOf(expected.stream()
                .map(row -> row.substring(0, row.lastIndexOf(' '))).toList());

        for (String row : expected) {
            String[] fields = row.split(" ", 3);
            Policy policy = Policy.valueOf(fields[2]);
            for (Identity identity : Identity.values()) {
                verifyRequest(fields[0], fields[1], policy, identity);
            }
        }
    }

    private void verifyRequest(String method, String path, Policy policy, Identity identity) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest(method, "/api" + path.replaceAll("\\{[^}]+}", "1"));
        request.setContextPath("/api");
        if (path.equals("/common/upload")) {
            request.setContentType(MediaType.MULTIPART_FORM_DATA_VALUE);
        }
        if (identity != Identity.ANONYMOUS) {
            UserRole role = identity == Identity.CLIENT ? UserRole.USER : UserRole.valueOf(identity.name());
            LoginUser user = new LoginUser(1L, identity.name(), identity.name(), null,
                    identity == Identity.CLIENT ? TokenType.CLIENT : TokenType.ADMIN, role,
                    identity == Identity.DOCTOR ? 12L : null, 1, null);
            request.addHeader(props.getJwt().getHeader(), props.getJwt().getPrefix() + jwt.create(user));
        }
        ServletRequestPathUtils.parseAndCache(request);
        HandlerExecutionChain chain = mappings.getHandler(request);
        assertThat(chain).as("%s %s", method, path).isNotNull();
        assertThat(chain.getInterceptorList()).anyMatch(AuthInterceptor.class::isInstance);
        MockHttpServletResponse response = new MockHttpServletResponse();
        boolean allowed = true;
        var completed = new ArrayList<org.springframework.web.servlet.HandlerInterceptor>();
        try {
            for (var interceptor : chain.getInterceptorList()) {
                if (!interceptor.preHandle(request, response, chain.getHandler())) {
                    allowed = false;
                    break;
                }
                completed.add(interceptor);
            }
            assertThat(allowed).as("%s %s %s %s", method, path, policy, identity)
                    .isEqualTo(policy.allows(identity));
            if (!allowed) {
                assertThat(response.getStatus()).isEqualTo(200);
                assertThat(mapper.readTree(response.getContentAsByteArray()).path("code").asInt())
                        .isEqualTo(identity == Identity.ANONYMOUS ? 401 : 403);
            }
        } finally {
            for (var interceptor : completed.reversed()) {
                interceptor.afterCompletion(request, response, chain.getHandler(), null);
            }
        }
    }

    private enum Identity { ANONYMOUS, CLIENT, ADMIN, DOCTOR }

    private enum Policy {
        PUBLIC, PUBLIC_MUTATION, CLIENT_ONLY, ADMIN_ONLY, DOCTOR_ONLY, STAFF_ANY, ANY_AUTHENTICATED;

        boolean allows(Identity identity) {
            return switch (this) {
                case PUBLIC, PUBLIC_MUTATION -> true;
                case CLIENT_ONLY -> identity == Identity.CLIENT;
                case ADMIN_ONLY -> identity == Identity.ADMIN;
                case DOCTOR_ONLY -> identity == Identity.DOCTOR;
                case STAFF_ANY -> identity == Identity.ADMIN || identity == Identity.DOCTOR;
                case ANY_AUTHENTICATED -> identity != Identity.ANONYMOUS;
            };
        }
    }

    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties(AppProperties.class)
    @Import({OpenApiContractTest.MinimalOpenApiConfig.class, WebMvcConfig.class, JwtUtils.class})
    static class MvcConfig {
        @Bean
        AccountGuard accountGuard() {
            AccountGuard accountGuard = mock(AccountGuard.class);
            when(accountGuard.active(any())).thenReturn(true);
            return accountGuard;
        }
    }
}
