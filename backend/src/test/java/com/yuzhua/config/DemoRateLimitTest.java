package com.yuzhua.config;

import com.yuzhua.common.BizException;
import com.yuzhua.controller.common.DemoController;
import com.yuzhua.coordination.RedisLink;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.WorkspaceRegistry;
import com.yuzhua.service.DemoWorkspaceService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class DemoRateLimitTest {
    private final WorkspaceRegistry spaces = mock(WorkspaceRegistry.class);
    private final DemoWorkspaceService service = mock(DemoWorkspaceService.class);
    private final RateLimitConfig limits = new RateLimitConfig(new RedisLink(false, "127.0.0.1", 6379, ""));
    private final DemoController controller = new DemoController(spaces, service, limits);
    private final MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/demo/workspaces");

    @AfterEach
    void clearScope() {
        ClinicContext.clear();
    }

    @Test
    void onlyCreatingAndResettingShareTheAddressQuotaAcrossSpaces() {
        ReflectionTestUtils.setField(limits, "enabled", true);
        request.setRemoteAddr("127.0.0.1");
        request.setContextPath("/api");
        request.setSecure(true);
        request.addHeader("X-Yuzhua-Demo", "1");
        when(spaces.enabled()).thenReturn(true);
        when(service.create(anyString(), anyBoolean())).thenReturn(8L);
        when(spaces.resolve(request)).thenReturn(8L);
        for (int i = 0; i < 20; i++) {
            var response = new MockHttpServletResponse();
            controller.workspace(request, response);
            assertThat(response.getHeader("Set-Cookie")).isNull();
        }
        verifyNoInteractions(service);
        when(spaces.resolve(request)).thenReturn(null);
        long start = System.currentTimeMillis() / 60_000;
        for (int i = 0; i <= 20; i++) {
            var response = new MockHttpServletResponse();
            try {
                if (i % 2 == 0) {
                    ClinicContext.clear();
                    controller.workspace(request, response);
                } else {
                    ClinicContext.set(i + 8L, null);
                    controller.reset(request, response);
                }
            } catch (BizException denied) {
                assertThat(denied.getCode()).isEqualTo(429);
                assertThat(i).isGreaterThanOrEqualTo(10);
                if (System.currentTimeMillis() / 60_000 == start) assertThat(i).isEqualTo(10);
                verify(service, times(i)).create(anyString(), anyBoolean());
                assertThat(response.getHeader("Set-Cookie")).isNull();
                request.setRemoteAddr("127.0.0.2");
                controller.workspace(request, response);
                assertThat(response.getHeader("Set-Cookie")).isNotNull();
                return;
            }
            assertThat(response.getHeader("Set-Cookie")).contains(WorkspaceRegistry.COOKIE + "=", "Path=/api/",
                    "HttpOnly", "SameSite=Strict", "Secure");
        }
        throw new AssertionError("跨空间反复创建未命中限流");
    }
}
