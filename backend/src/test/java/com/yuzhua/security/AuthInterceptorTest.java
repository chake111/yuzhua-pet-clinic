package com.yuzhua.security;

import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.props.AppProperties;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.method.HandlerMethod;
import tools.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AuthInterceptorTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private final AppProperties props = new AppProperties();
    private final AccountGuard guard = mock(AccountGuard.class);
    private final JwtUtils jwt;
    private final AuthInterceptor interceptor;

    AuthInterceptorTest() {
        props.getJwt().setSecret("auth-interceptor-test-secret-key-32-bytes");
        jwt = new JwtUtils(props);
        when(guard.active(any())).thenReturn(true);
        interceptor = new AuthInterceptor(jwt, props, guard, MAPPER);
    }

    @AfterEach
    void clearContext() {
        UserContext.clear();
        ClinicContext.clear();
    }

    @Test
    void publicReadHandlerRejectsMutation() throws Exception {
        HandlerMethod handler = handler("publicRead");
        for (String method : new String[]{"GET", "HEAD", "OPTIONS"}) {
            assertThat(interceptor.preHandle(request(method, "/client/test"), new MockHttpServletResponse(), handler))
                    .isTrue();
        }
        assertRejected(request("POST", "/client/test"), handler, 403);
    }

    @Test
    void publicMutationAllowsAnonymous() throws Exception {
        assertThat(interceptor.preHandle(request("POST", "/client/auth/login"),
                new MockHttpServletResponse(), handler("publicMutation"))).isTrue();
    }

    @Test
    void unannotatedAdminHandlerIsDeniedToEveryIdentity() throws Exception {
        HandlerMethod handler = handler("protectedHandler");
        MockHttpServletRequest request = request("GET", "/admin/test");
        assertRejected(request, handler, 401);
        for (UserRole role : UserRole.values()) {
            MockHttpServletRequest authenticated = request("GET", "/admin/test");
            authorize(authenticated, token(role));
            assertRejected(authenticated, handler, 403);
        }
    }

    @Test
    void unmappedNamespaceRejectsAnonymousAndAuthenticatedHandlers() throws Exception {
        HandlerMethod handler = handler("protectedHandler");
        MockHttpServletRequest request = request("GET", "/client-other/test");
        assertRejected(request, handler, 401);
        authorize(request, token(UserRole.USER));
        assertRejected(request, handler, 403);
    }

    @Test
    void resourceHandlersAndPreflightPassThrough() throws Exception {
        assertThat(interceptor.preHandle(request("GET", "/admin/missing"),
                new MockHttpServletResponse(), new Object())).isTrue();
        assertThat(interceptor.preHandle(request("OPTIONS", "/admin/test"),
                new MockHttpServletResponse(), handler("protectedHandler"))).isTrue();
    }

    @Test
    void expiredAndTamperedCredentialsAreRejected() throws Exception {
        HandlerMethod handler = handler("protectedHandler");
        String valid = token(UserRole.USER);
        int signatureStart = valid.lastIndexOf('.') + 1;
        char replacement = valid.charAt(signatureStart) == 'a' ? 'b' : 'a';
        MockHttpServletRequest tampered = request("GET", "/client/test");
        authorize(tampered, valid.substring(0, signatureStart) + replacement + valid.substring(signatureStart + 1));
        assertRejected(tampered, handler, 401);

        props.getJwt().setExpireSeconds(-60);
        MockHttpServletRequest expired = request("GET", "/client/test");
        authorize(expired, token(UserRole.USER));
        assertRejected(expired, handler, 401);
    }

    @Test
    void inactiveAccountIsRejectedAndCompletedRequestsClearIdentity() throws Exception {
        HandlerMethod handler = handler("protectedHandler");
        MockHttpServletRequest request = request("GET", "/client/test");
        MockHttpServletResponse response = new MockHttpServletResponse();
        authorize(request, token(UserRole.USER));
        assertThat(interceptor.preHandle(request, response, handler)).isTrue();
        assertThat(UserContext.get()).isNotNull();
        interceptor.afterCompletion(request, response, handler, new IllegalStateException());
        assertThat(UserContext.get()).isNull();

        when(guard.active(any())).thenReturn(false);
        assertRejected(request, handler, 401);
    }

    @Test
    void clinicAdminCannotReadConsultsOrWriteSharedRecords() throws Exception {
        String clinicAdmin = token(UserRole.ADMIN, 8, 12L);
        ClinicContext.set(8, null);
        assertRejected(signed("GET", "/admin/appointment/1", clinicAdmin), handler("clinical"), 403);
        for (String route : new String[]{"/admin/user/1", "/admin/pet/1", "/admin/department/1"}) {
            assertRejected(signed("PUT", route, clinicAdmin), handler("admin"), 403);
        }
        assertRejected(signed("GET", "/admin/user/1", token(UserRole.DOCTOR, 8, 12L)), handler("admin"), 403);
        assertRejected(signed("GET", "/admin/user/1", token(UserRole.ADMIN)), handler("admin"), 401);
        assertRejected(signed("GET", "/client/test", clinicAdmin), handler("protectedHandler"), 403);
        assertRejected(signed("PUT", "/admin/user/1", token(UserRole.ADMIN, 8, null)), handler("admin"), 403);
        ClinicContext.clear();
        assertPermitted(signed("PUT", "/admin/user/1", token(UserRole.ADMIN)), "admin", null);
    }

    @Test
    void allowedClinicOperationsSetAndClearTheClinicEvenOnFailure() throws Exception {
        String clinicAdmin = token(UserRole.ADMIN, 8, 12L);
        for (String method : new String[]{"GET", "HEAD"}) {
            ClinicContext.set(8, null);
            assertPermitted(signed(method, "/admin/user/1", clinicAdmin), "admin", 12L);
        }
        ClinicContext.set(8, null);
        var checkIn = signed("POST", "/admin/appointment/1/check-in", clinicAdmin);
        checkIn.setAttribute(org.springframework.web.servlet.HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE,
                "/admin/appointment/{id}/check-in");
        assertPermitted(checkIn, "admin", 12L);
    }

    @Test
    void publicFileWithAuthorizationHeaderMustAuthenticate() throws Exception {
        String path = "/common/files/test";
        assertPermitted(request("GET", path), "publicRead", null);
        assertRejected(signed("GET", path, "invalid"), handler("publicRead"), 401);
        assertPermitted(signed("GET", path, token(UserRole.USER)), "publicRead", null);
        assertPermitted(signed("GET", "/client/test", "invalid"), "publicRead", null);
    }

    private void assertPermitted(MockHttpServletRequest request, String name, Long clinic) throws Exception {
        HandlerMethod handler = handler(name);
        MockHttpServletResponse response = new MockHttpServletResponse();
        assertThat(interceptor.preHandle(request, response, handler)).isTrue();
        assertThat(ClinicContext.clinicId()).isEqualTo(clinic);
        interceptor.afterCompletion(request, response, handler, new IllegalStateException());
        assertThat(ClinicContext.workspaceId()).isOne();
        assertThat(ClinicContext.clinicId()).isNull();
        assertThat(UserContext.get()).isNull();
    }

    private MockHttpServletRequest signed(String method, String path, String token) {
        MockHttpServletRequest request = request(method, path);
        authorize(request, token);
        return request;
    }

    private void assertRejected(MockHttpServletRequest request, HandlerMethod handler, int code) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        assertThat(interceptor.preHandle(request, response, handler)).isFalse();
        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(MAPPER.readTree(response.getContentAsByteArray()).path("code").asInt()).isEqualTo(code);
        assertThat(UserContext.get()).isNull();
    }

    private static HandlerMethod handler(String name) throws NoSuchMethodException {
        return new HandlerMethod(new Stub(), Stub.class.getDeclaredMethod(name));
    }

    private static MockHttpServletRequest request(String method, String path) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, "/api" + path);
        request.setContextPath("/api");
        request.setServletPath(path);
        return request;
    }

    private void authorize(MockHttpServletRequest request, String token) {
        request.addHeader(props.getJwt().getHeader(), props.getJwt().getPrefix() + token);
    }

    private String token(UserRole role) {
        return token(role, 1, null);
    }

    private String token(UserRole role, long workspace, Long clinic) {
        LoginUser user = new LoginUser();
        user.setWorkspaceId(workspace);
        user.setClinicId(clinic);
        user.setId(1L);
        user.setTyp(role == UserRole.USER ? TokenType.CLIENT : TokenType.ADMIN);
        user.setRole(role);
        user.setDoctorId(role == UserRole.DOCTOR ? 12L : null);
        user.setTokenVersion(1);
        user.setUsername(role.name());
        return jwt.create(user);
    }

    static class Stub {
        @RequireRole(AdminRole.ADMIN)
        public void admin() {
        }

        @RequireRole(value = AdminRole.ADMIN, allowClinicAdmin = false)
        public void clinical() {
        }

        @PublicEndpoint
        public void publicRead() {
        }

        @PublicEndpoint(allowMutation = true)
        public void publicMutation() {
        }

        public void protectedHandler() {
        }
    }
}
