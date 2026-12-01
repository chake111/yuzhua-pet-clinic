package com.yuzhua.security;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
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
