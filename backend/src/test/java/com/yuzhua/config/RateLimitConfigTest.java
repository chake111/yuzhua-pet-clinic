package com.yuzhua.config;

import com.yuzhua.common.BizException;
import com.yuzhua.coordination.RedisLink;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.UserContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;

import static org.assertj.core.api.Assertions.assertThat;

class RateLimitConfigTest {
    private final RedisLink disabled = new RedisLink(false, "127.0.0.1", 6379, "");
    private final RateLimitConfig limits = new RateLimitConfig(disabled);
    private final MockHttpServletResponse response = new MockHttpServletResponse();

    @AfterEach
    void reset() {
        UserContext.clear();
        ClinicContext.clear();
        disabled.stop();
    }

    @Test
    void disabledRedisAllowsSeparateFallbackLimitsForEachEndpointAndWorkspace() {
        UserContext.clear();
        ReflectionTestUtils.setField(limits, "enabled", true);
        limits.addInterceptors(new InterceptorRegistry());
        assertThat(disabled.subscribe("test", new io.lettuce.core.pubsub.RedisPubSubAdapter<>())).isNull();
        enforce("/api/client/auth/login", 30);
        enforce("/api/common/upload", 60);
        enforce("/api/client/appointment", 40);
        ClinicContext.set(7, null);
        assertThat(limits.preHandle(new MockHttpServletRequest("POST", "/api/client/appointment"), response, this))
                .isTrue();
    }

    private void enforce(String uri, int quota) {
        var request = new MockHttpServletRequest("POST", uri);
        request.setRemoteAddr("127.0.0.1");
        // 最多跨一个真实窗口，始终验证至少完整获得一次额度。
        long start = System.currentTimeMillis() / 60_000;
        for (int i = 0; i <= 2 * quota; i++) {
            try {
                assertThat(limits.preHandle(request, response, this)).isTrue();
            } catch (BizException denied) {
                assertThat(denied.getCode()).isEqualTo(429);
                assertThat(i).isGreaterThanOrEqualTo(quota);
                if (System.currentTimeMillis() / 60_000 == start) {
                    assertThat(i).isEqualTo(quota);
                }
                request.setMethod("GET");
                assertThat(limits.preHandle(request, response, this)).isTrue();
                return;
            }
        }
        throw new AssertionError("未命中限流");
    }
}
