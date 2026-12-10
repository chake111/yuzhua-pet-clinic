package com.yuzhua.security;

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
        return request;
    }

    private void authorize(MockHttpServletRequest request, String token) {
        request.addHeader(props.getJwt().getHeader(), props.getJwt().getPrefix() + token);
    }

    private String token(UserRole role) {
        LoginUser user = new LoginUser();
        user.setId(1L);
        user.setTyp(role == UserRole.USER ? TokenType.CLIENT : TokenType.ADMIN);
        user.setRole(role);
        user.setDoctorId(role == UserRole.DOCTOR ? 12L : null);
        user.setTokenVersion(1);
        user.setUsername(role.name());
        return jwt.create(user);
    }

    static class Stub {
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
