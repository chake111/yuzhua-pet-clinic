package com.yuzhua.config;

import com.yuzhua.common.BizException;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.WorkspaceRegistry;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
@RequiredArgsConstructor
@ConditionalOnProperty(name = "yuzhua.demo.enabled", havingValue = "true")
public class DemoWebConfig implements WebMvcConfigurer, HandlerInterceptor {
    private final WorkspaceRegistry spaces;

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(this).order(-1).addPathPatterns("/client/**", "/admin/**", "/common/**",
                "/demo/session", "/demo/reset");
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if ("OPTIONS".equals(request.getMethod())) {
            return true;
        }
        String path = request.getServletPath();
        if (path.endsWith("/auth/register") || path.endsWith("/auth/login") || path.endsWith("/auth/password")) {
            throw BizException.forbidden("此站点仅供演示，请使用体验身份");
        }
        response.setHeader("Cache-Control", "private, no-store");
        Long id = spaces.resolve(request);
        if (id == null) {
            throw new BizException(401, "演示空间已过期，请重新进入");
        }
        ClinicContext.set(id, null);
        return true;
    }

    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response,
                                Object handler, @Nullable Exception ex) {
        ClinicContext.clear();
    }
}
