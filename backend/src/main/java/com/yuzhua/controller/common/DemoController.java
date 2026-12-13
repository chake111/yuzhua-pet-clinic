package com.yuzhua.controller.common;

import com.yuzhua.common.BizException;
import com.yuzhua.common.Result;
import com.yuzhua.config.RateLimitConfig;
import com.yuzhua.security.PublicEndpoint;
import com.yuzhua.security.WorkspaceRegistry;
import com.yuzhua.service.DemoWorkspaceService;
import com.yuzhua.vo.LoginVo;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.util.UUID;

@RestController
@RequestMapping("/demo")
@RequiredArgsConstructor
public class DemoController {
    public record Workspace(boolean enabled, long id) {}
    public record Session(@NotNull DemoWorkspaceService.Role role, @org.jspecify.annotations.Nullable Long clinicId) {}
    private static final Duration MAX_AGE = Duration.ofDays(1);
    private final WorkspaceRegistry spaces;
    private final DemoWorkspaceService service;
    private final RateLimitConfig limits;

    @Operation(operationId = "demoWorkspace", summary = "建立或恢复本浏览器体验空间")
    @PostMapping("/workspaces")
    @PublicEndpoint(allowMutation = true)
    public Result<Workspace> workspace(HttpServletRequest request, HttpServletResponse response) {
        if (!spaces.enabled()) {
            return Result.ok(new Workspace(false, 1));
        }
        requireSameSite(request);
        Long id = spaces.resolve(request);
        return Result.ok(id == null ? create(request, response, false) : new Workspace(true, id));
    }

    @Operation(operationId = "demoReset", summary = "关闭原空间并创建新的演示数据")
    @PostMapping("/reset")
    @PublicEndpoint(allowMutation = true)
    public Result<Workspace> reset(HttpServletRequest request, HttpServletResponse response) {
        requireSameSite(request);
        return Result.ok(create(request, response, true));
    }

    @Operation(operationId = "demoSession", summary = "签发本空间指定角色的登录凭证")
    @PostMapping("/session")
    @PublicEndpoint(allowMutation = true)
    public Result<LoginVo> session(@Valid @RequestBody Session form, HttpServletRequest request) {
        requireSameSite(request);
        return Result.ok(service.session(form.role(), form.clinicId()));
    }

    private void requireSameSite(HttpServletRequest request) {
        if (!spaces.enabled() || !"1".equals(request.getHeader("X-Yuzhua-Demo"))
                || "cross-site".equals(request.getHeader("Sec-Fetch-Site"))) {
            throw BizException.forbidden("请从本站进入演示");
        }
    }

    private Workspace create(HttpServletRequest request, HttpServletResponse response, boolean reset) {
        limits.creatingWorkspace(request);
        String secret = UUID.randomUUID().toString() + UUID.randomUUID();
        long id = service.create(secret, reset);
        var cookie = ResponseCookie.from(WorkspaceRegistry.COOKIE, secret)
                .httpOnly(true).secure(request.isSecure()).sameSite("Strict")
                .path(request.getContextPath() + "/").maxAge(MAX_AGE).build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        return new Workspace(true, id);
    }
}
