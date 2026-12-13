package com.yuzhua.security;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;
import org.springframework.web.util.UriComponentsBuilder;

import java.util.List;
import java.util.Map;

/**
 * WebSocket 握手纵深防御拦截器。
 *
 * <p>浏览器仅在建连后的首帧 {@code AUTH} 提交 JWT，握手 URL 不得携带 {@code ?token=}；
 * 若请求查询参数包含 {@code token} 键（无论是否为空），直接以 HTTP 400 拒绝升级且严禁记录凭据值。
 */
@Slf4j
@Component
public class WsHandshakeInterceptor implements HandshakeInterceptor {

    public static final String ATTR_USER = "loginUser";

    @Override
    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                   WebSocketHandler wsHandler, Map<String, Object> attributes) {
        Map<String, List<String>> query = UriComponentsBuilder.fromUri(request.getURI())
                .build().getQueryParams();
        if (query.containsKey("token")) {
            response.setStatusCode(HttpStatus.BAD_REQUEST);
            log.debug("WebSocket 握手被拒：禁止在 query 参数中携带 token uri={}", request.getURI().getPath());
            return false;
        }
        return true;
    }

    @Override
    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                               WebSocketHandler wsHandler, @Nullable Exception exception) {
        // 原因: 101 升级由 Spring 收尾，握手拦截器无额外状态需要清理
    }
}
