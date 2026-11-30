package com.yuzhua.security;

import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.props.AppProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.http.server.ServletServerHttpResponse;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.socket.WebSocketHandler;

import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class WsHandshakeInterceptorTest {

    private static final String TEST_SECRET = "ws-handshake-interceptor-test-secret-key!";

    private JwtUtils jwtUtils;
    private AccountGuard accountGuard;
    private WsHandshakeInterceptor interceptor;
    private WebSocketHandler wsHandler;

    @BeforeEach
    void setUp() {
        AppProperties props = new AppProperties();
        props.getJwt().setSecret(TEST_SECRET);
        jwtUtils = new JwtUtils(props);
        accountGuard = mock(AccountGuard.class);
        when(accountGuard.active(any())).thenReturn(true);
        interceptor = new WsHandshakeInterceptor(jwtUtils, accountGuard);
        wsHandler = mock(WebSocketHandler.class);
    }

    @Test
    void queryTokenTakesPriorityOverAuthorizationHeader() {
        String validClientToken = jwtUtils.create(clientUser(11L));
        String validDoctorToken = jwtUtils.create(doctorUser(22L, 9001L));

        MockHttpServletRequest reqValidQuery = new MockHttpServletRequest("GET", "/api/ws/consult");
        reqValidQuery.setQueryString("token=" + validClientToken);
        reqValidQuery.addHeader(HttpHeaders.AUTHORIZATION, "Bearer invalid.jwt.token");
        MockHttpServletResponse resp1 = new MockHttpServletResponse();
        Map<String, Object> attrs1 = new HashMap<>();

        boolean ok = interceptor.beforeHandshake(
                new ServletServerHttpRequest(reqValidQuery), new ServletServerHttpResponse(resp1), wsHandler, attrs1);
        assertThat(ok).isTrue();
        assertThat(((LoginUser) attrs1.get(WsHandshakeInterceptor.ATTR_USER)).getId()).isEqualTo(11L);

        MockHttpServletRequest reqInvalidQuery = new MockHttpServletRequest("GET", "/api/ws/consult");
        reqInvalidQuery.setQueryString("token=not-a-jwt");
        reqInvalidQuery.addHeader(HttpHeaders.AUTHORIZATION, "Bearer " + validDoctorToken);
        MockHttpServletResponse resp2 = new MockHttpServletResponse();
        Map<String, Object> attrs2 = new HashMap<>();

        boolean rejected = interceptor.beforeHandshake(
                new ServletServerHttpRequest(reqInvalidQuery), new ServletServerHttpResponse(resp2), wsHandler, attrs2);
        assertThat(rejected).isFalse();
        assertThat(resp2.getStatus()).isEqualTo(HttpStatus.UNAUTHORIZED.value());
        assertThat(attrs2).isEmpty();
    }

    @Test
    void fallsBackToAuthorizationBearerWhenQueryTokenMissingOrBlank() {
        String doctorToken = jwtUtils.create(doctorUser(22L, 9001L));

        for (String queryString : new String[]{null, "token="}) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/ws/consult");
            if (queryString != null) {
                req.setQueryString(queryString);
            }
            req.addHeader(HttpHeaders.AUTHORIZATION, "Bearer " + doctorToken);
            MockHttpServletResponse resp = new MockHttpServletResponse();
            Map<String, Object> attrs = new HashMap<>();

            boolean ok = interceptor.beforeHandshake(
                    new ServletServerHttpRequest(req), new ServletServerHttpResponse(resp), wsHandler, attrs);
            assertThat(ok).isTrue();
            LoginUser logged = (LoginUser) attrs.get(WsHandshakeInterceptor.ATTR_USER);
            assertThat(logged.isDoctor()).isTrue();
            assertThat(logged.getDoctorId()).isEqualTo(9001L);
        }
    }

    @Test
    void rejectsMissingOrInvalidTokenWith401AndAdminWith403() {
        MockHttpServletRequest missingReq = new MockHttpServletRequest("GET", "/api/ws/consult");
        MockHttpServletResponse missingResp = new MockHttpServletResponse();
        Map<String, Object> missingAttrs = new HashMap<>();
        assertThat(interceptor.beforeHandshake(
                new ServletServerHttpRequest(missingReq), new ServletServerHttpResponse(missingResp), wsHandler, missingAttrs))
                .isFalse();
        assertThat(missingResp.getStatus()).isEqualTo(HttpStatus.UNAUTHORIZED.value());

        MockHttpServletRequest badReq = new MockHttpServletRequest("GET", "/api/ws/consult");
        badReq.setQueryString("token=tampered.token.value");
        MockHttpServletResponse badResp = new MockHttpServletResponse();
        assertThat(interceptor.beforeHandshake(
                new ServletServerHttpRequest(badReq), new ServletServerHttpResponse(badResp), wsHandler, new HashMap<>()))
                .isFalse();
        assertThat(badResp.getStatus()).isEqualTo(HttpStatus.UNAUTHORIZED.value());

        String adminToken = jwtUtils.create(adminUser(1L));
        MockHttpServletRequest adminReq = new MockHttpServletRequest("GET", "/api/ws/consult");
        adminReq.setQueryString("token=" + adminToken);
        MockHttpServletResponse adminResp = new MockHttpServletResponse();
        Map<String, Object> adminAttrs = new HashMap<>();
        assertThat(interceptor.beforeHandshake(
                new ServletServerHttpRequest(adminReq), new ServletServerHttpResponse(adminResp), wsHandler, adminAttrs))
                .isFalse();
        assertThat(adminResp.getStatus()).isEqualTo(HttpStatus.FORBIDDEN.value());
        assertThat(adminAttrs).isEmpty();
    }

    @Test
    void rejectsInactiveAccountWith401() {
        when(accountGuard.active(any())).thenReturn(false);
        String clientToken = jwtUtils.create(clientUser(11L));

        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/ws/consult");
        req.setQueryString("token=" + clientToken);
        MockHttpServletResponse resp = new MockHttpServletResponse();
        Map<String, Object> attrs = new HashMap<>();

        boolean ok = interceptor.beforeHandshake(
                new ServletServerHttpRequest(req), new ServletServerHttpResponse(resp), wsHandler, attrs);
        assertThat(ok).isFalse();
        assertThat(resp.getStatus()).isEqualTo(HttpStatus.UNAUTHORIZED.value());
        assertThat(attrs).isEmpty();
    }

    @Test
    void injectsUserAndOnlyValidNumericSessionIdForOwnerAndDoctor() {
        String ownerToken = jwtUtils.create(clientUser(11L));
        MockHttpServletRequest ownerReq = new MockHttpServletRequest("GET", "/api/ws/consult");
        ownerReq.setQueryString("token=" + ownerToken + "&sessionId=501");
        MockHttpServletResponse ownerResp = new MockHttpServletResponse();
        Map<String, Object> ownerAttrs = new HashMap<>();

        boolean ownerOk = interceptor.beforeHandshake(
                new ServletServerHttpRequest(ownerReq), new ServletServerHttpResponse(ownerResp), wsHandler, ownerAttrs);
        assertThat(ownerOk).isTrue();
        assertThat(((LoginUser) ownerAttrs.get(WsHandshakeInterceptor.ATTR_USER)).isClient()).isTrue();
        assertThat(ownerAttrs.get(WsHandshakeInterceptor.ATTR_SESSION_ID)).isEqualTo(501L);

        String doctorToken = jwtUtils.create(doctorUser(22L, 9001L));
        for (String badSid : new String[]{"", "%20", "abc", "-5", "12a"}) {
            MockHttpServletRequest docReq = new MockHttpServletRequest("GET", "/api/ws/consult");
            docReq.setQueryString("token=" + doctorToken + "&sessionId=" + badSid);
            MockHttpServletResponse docResp = new MockHttpServletResponse();
            Map<String, Object> docAttrs = new HashMap<>();
            ServletServerHttpRequest serverReq = new ServletServerHttpRequest(docReq);
            ServletServerHttpResponse serverResp = new ServletServerHttpResponse(docResp);

            assertThat(interceptor.beforeHandshake(serverReq, serverResp, wsHandler, docAttrs)).isTrue();
            assertThat(((LoginUser) docAttrs.get(WsHandshakeInterceptor.ATTR_USER)).isDoctor()).isTrue();
            assertThat(docAttrs).doesNotContainKey(WsHandshakeInterceptor.ATTR_SESSION_ID);
            interceptor.afterHandshake(serverReq, serverResp, wsHandler, null);
        }
    }

    private static LoginUser clientUser(Long id) {
        return new LoginUser(id, "user" + id, "宠主", null, TokenType.CLIENT, UserRole.USER, null, 1, null);
    }

    private static LoginUser doctorUser(Long id, Long doctorId) {
        return new LoginUser(id, "doc" + id, "医生", null, TokenType.ADMIN, UserRole.DOCTOR, doctorId, 1, null);
    }

    private static LoginUser adminUser(Long id) {
        return new LoginUser(id, "admin" + id, "管理员", null, TokenType.ADMIN, UserRole.ADMIN, null, 1, null);
    }
}
