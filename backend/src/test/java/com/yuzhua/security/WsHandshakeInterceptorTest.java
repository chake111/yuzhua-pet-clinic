package com.yuzhua.security;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.http.server.ServletServerHttpResponse;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.socket.WebSocketHandler;

import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

class WsHandshakeInterceptorTest {

    private WsHandshakeInterceptor interceptor;
    private WebSocketHandler wsHandler;

    @BeforeEach
    void setUp() {
        interceptor = new WsHandshakeInterceptor();
        wsHandler = mock(WebSocketHandler.class);
    }

    @Test
    void httpAndHandshakeResolveTheSameActiveWorkspace() {
        var db = mock(org.springframework.jdbc.core.JdbcTemplate.class);
        WorkspaceRegistry spaces = new WorkspaceRegistry(db);
        org.springframework.test.util.ReflectionTestUtils.setField(spaces, "enabled", true);
        org.springframework.test.util.ReflectionTestUtils.setField(interceptor, "spaces", spaces);
        var servlet = new MockHttpServletRequest("GET", "/api/ws/consult");
        var http = new com.yuzhua.config.DemoWebConfig(spaces);
        var api = new MockHttpServletRequest("GET", "/api/client/catalog/home");
        api.setServletPath("/client/catalog/home");
        var response = new MockHttpServletResponse();
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> http.preHandle(api, response, wsHandler))
                .isInstanceOf(com.yuzhua.common.BizException.class);
        var attributes = new HashMap<String, Object>();
        var noCookie = new MockHttpServletResponse();
        assertThat(interceptor.beforeHandshake(new ServletServerHttpRequest(servlet),
                new ServletServerHttpResponse(noCookie), wsHandler, attributes)).isFalse();
        assertThat(noCookie.getStatus()).isEqualTo(401);
        servlet.setCookies(new jakarta.servlet.http.Cookie(WorkspaceRegistry.COOKIE, "demo"));
        assertThat(interceptor.beforeHandshake(new ServletServerHttpRequest(servlet),
                new ServletServerHttpResponse(new MockHttpServletResponse()), wsHandler, attributes)).isFalse();
        assertThat(attributes).isEmpty();
        org.mockito.Mockito.when(db.query(org.mockito.Mockito.contains("key_hash"),
                org.mockito.Mockito.<RowMapper<WorkspaceRegistry.Visit>>any(), org.mockito.Mockito.eq("demo")))
                .thenReturn(java.util.List.of(new WorkspaceRegistry.Visit(9L, false)));
        assertThat(interceptor.beforeHandshake(new ServletServerHttpRequest(servlet),
                new ServletServerHttpResponse(new MockHttpServletResponse()), wsHandler, attributes)).isTrue();
        assertThat(attributes).containsOnlyKeys(WsHandshakeInterceptor.ATTR_WORKSPACE)
                .containsEntry(WsHandshakeInterceptor.ATTR_WORKSPACE, 9L);
        api.setCookies(new jakarta.servlet.http.Cookie(WorkspaceRegistry.COOKIE, "demo"));
        try {
            assertThat(http.preHandle(api, response, wsHandler)).isTrue();
            assertThat(response.getHeader("Cache-Control")).isEqualTo("private, no-store");
            assertThat(attributes.get(WsHandshakeInterceptor.ATTR_WORKSPACE)).isEqualTo(ClinicContext.workspaceId());
        } finally {
            http.afterCompletion(api, response, wsHandler, null);
        }
        assertThat(ClinicContext.workspaceId()).isEqualTo(1L);
        org.mockito.Mockito.verify(db, org.mockito.Mockito.never()).update(
                org.mockito.Mockito.contains("last_active_at"), org.mockito.Mockito.eq(9L));
    }

    @Test
    void allowsHandshakeWithoutQueryTokenAndDoesNotPopulateUserAttribute() {
        for (String queryString : new String[]{null, "sessionId=501", "token2=abc"}) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/ws/consult");
            if (queryString != null) {
                req.setQueryString(queryString);
            }
            MockHttpServletResponse resp = new MockHttpServletResponse();
            Map<String, Object> attrs = new HashMap<>();
            ServletServerHttpRequest serverReq = new ServletServerHttpRequest(req);
            ServletServerHttpResponse serverResp = new ServletServerHttpResponse(resp);

            boolean ok = interceptor.beforeHandshake(serverReq, serverResp, wsHandler, attrs);
            assertThat(ok).isTrue();
            assertThat(resp.getStatus()).isEqualTo(HttpStatus.OK.value());
            assertThat(attrs).isEmpty();
            interceptor.afterHandshake(serverReq, serverResp, wsHandler, null);
        }
    }

    @Test
    void rejectsQueryTokenWith400BadRequest() {
        for (String queryString : new String[]{"token=jwt.value", "token=", "foo=1&token=abc"}) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/ws/consult");
            req.setQueryString(queryString);
            MockHttpServletResponse resp = new MockHttpServletResponse();
            Map<String, Object> attrs = new HashMap<>();

            boolean ok = interceptor.beforeHandshake(
                    new ServletServerHttpRequest(req), new ServletServerHttpResponse(resp), wsHandler, attrs);
            assertThat(ok).isFalse();
            assertThat(resp.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST.value());
            assertThat(attrs).isEmpty();
        }
    }
}
