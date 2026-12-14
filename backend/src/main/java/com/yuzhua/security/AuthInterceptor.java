package com.yuzhua.security;

import tools.jackson.databind.ObjectMapper;
import com.yuzhua.common.EmptyResult;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.props.AppProperties;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.http.MediaType;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.web.servlet.HandlerMapping;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 隔离用户端与后台两套登录体系。
 *
 * 受保护请求签名通过后仍需回查账号状态和令牌版本，使停用与改密作用于已经签发的令牌。
 */
@Slf4j
@RequiredArgsConstructor
public class AuthInterceptor implements HandlerInterceptor {

    // 按 MVC 解析后的路由模板放行。新增写入口默认对公开体验关闭。
    private static final Set<String> SHOWCASE_POSTS = Set.of(
            "/client/appointment", "/client/appointment/resolve", "/client/appointment/{id}/cancel",
            "/client/payments", "/client/review", "/client/consult/sessions", "/client/consult/{id}/close",
            "/admin/appointment/{id}/check-in", "/admin/appointment/{id}/accept",
            "/admin/appointment/{id}/finish", "/admin/appointment/{id}/cancel",
            "/admin/appointment/{id}/follow-up", "/admin/schedule/{id}/cancel-clinic",
            "/admin/record/appointment/{appointmentId}", "/admin/consult/{id}/accept", "/admin/consult/{id}/close");

    private final JwtUtils jwtUtils;
    private final AppProperties props;
    private final AccountGuard accountGuard;
    private final ObjectMapper objectMapper;
    private final Map<Method, Optional<PublicEndpoint>> publicCache = new ConcurrentHashMap<>();

    /**
     * 仅从请求头解析 JWT（拒绝 query 参数避免泄露至访问日志），先校验 @PublicEndpoint，
     * 再按路径隔离两套登录体系、回查账号状态与令牌版本，并在后台强制执行 @RequireRole Fail-Closed。
     */
    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        String method = request.getMethod();
        if ("OPTIONS".equals(method) || !(handler instanceof HandlerMethod hm)) {
            return true;
        }
        PublicEndpoint publicEndpoint = findPublicEndpoint(hm);
        boolean signedFile = signedFileRequest(request);
        if (isPublic(publicEndpoint, signedFile)) {
            if ("GET".equals(method) || "HEAD".equals(method) || allowsWrite(publicEndpoint)) {
                return catalogScope(request, response);
            }
            reject(response, 403, "当前请求方式无权匿名访问");
            return false;
        }

        // 原因: getRequestURI() 含 contextPath（/api），剥离前缀后才能按 /admin/ /client/ 判定
        String path = request.getRequestURI().substring(request.getContextPath().length());

        // 原因: REST 仅认请求头 token，避免 ?token= 落入访问日志与浏览器历史
        String token = jwtUtils.strip(request.getHeader(props.getJwt().getHeader()));
        if (token == null || token.isBlank()) {
            reject(response, 401, "请先登录");
            return false;
        }

        LoginUser user = jwtUtils.parse(token);
        if (user == null) {
            reject(response, 401, "登录已过期，请重新登录");
            return false;
        }

        return authorize(request, response, user, hm, path);
    }

    private boolean authorize(HttpServletRequest request, HttpServletResponse response, LoginUser user,
                              HandlerMethod hm, String path) throws Exception {
        String method = request.getMethod();
        boolean needAdmin = path.startsWith("/admin/");
        String scopeDeny = checkTokenScope(path, user);
        if (scopeDeny != null) {
            reject(response, 403, scopeDeny);
            return false;
        }

        if (ClinicContext.workspaceId() != 1L && user.getWorkspaceId() != ClinicContext.workspaceId()) {
            reject(response, 401, "登录已失效，请重新登录");
            return false;
        }
        if (!accountGuard.active(user)) {
            reject(response, 401, "账号状态或权限已变化，请重新登录");
            return false;
        }

        String deny = checkRole(hm, user, needAdmin);
        if (deny != null) {
            reject(response, 403, deny);
            return false;
        }

        if (user.getWorkspaceId() > 1 && !showcaseAllowed(request, user, method)) {
            reject(response, 403, "共享体验已关闭此操作，请使用样本资料");
            return false;
        }
        if (restrictedWrite(user, path, method)) {
            reject(response, 403, "请由总部管理共享档案及科室");
            return false;
        }
        ClinicContext.set(user.getWorkspaceId(), user.getClinicId());
        UserContext.set(user);
        return true;
    }

    private static boolean showcaseAllowed(HttpServletRequest request, LoginUser user, String method) {
        if ("GET".equals(method) || "HEAD".equals(method)) return true;
        Object route = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
        return !user.isPlatformAdmin() && "POST".equals(method) && route != null && SHOWCASE_POSTS.contains(route.toString());
    }

    private boolean catalogScope(HttpServletRequest request, HttpServletResponse response) throws Exception {
        Object pattern = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
        if (pattern == null || !pattern.toString().startsWith("/client/catalog/")) return true;
        String header = request.getHeader(props.getJwt().getHeader());
        LoginUser user = jwtUtils.parse(jwtUtils.strip(header));
        if (user == null || user.getWorkspaceId() == 1L) return true;
        if (!accountGuard.active(user)) {
            reject(response, 401, "体验已结束，请重新进入");
            return false;
        }
        response.setHeader("Cache-Control", "private, no-store");
        ClinicContext.set(user.getWorkspaceId(), null);
        return true;
    }

    private static boolean isPublic(@Nullable PublicEndpoint endpoint, boolean signed) {
        return endpoint != null && !signed;
    }

    private static boolean allowsWrite(@Nullable PublicEndpoint endpoint) {
        return endpoint != null && endpoint.allowMutation();
    }

    private boolean signedFileRequest(HttpServletRequest request) {
        return request.getServletPath().startsWith("/common/files/")
                && request.getHeader(props.getJwt().getHeader()) != null;
    }

    private static boolean restrictedWrite(LoginUser user, String path, String method) {
        return user.isClinicAdmin() && !"GET".equals(method) && !"HEAD".equals(method)
                && (path.startsWith("/admin/user") || path.startsWith("/admin/pet")
                || path.startsWith("/admin/department"));
    }

    private @Nullable String checkTokenScope(String path, LoginUser user) {
        if (path.startsWith("/admin/")) {
            return user.getTyp() == TokenType.ADMIN ? null : "无权访问后台";
        }
        if (path.startsWith("/client/")) {
            return user.getTyp() == TokenType.CLIENT ? null : "请使用用户端账号访问";
        }
        return path.startsWith("/common/") ? null : "当前路径不允许访问";
    }

    private @Nullable PublicEndpoint findPublicEndpoint(HandlerMethod hm) {
        return publicCache.computeIfAbsent(hm.getMethod(), method -> {
            PublicEndpoint ann = hm.getMethodAnnotation(PublicEndpoint.class);
            if (ann == null) {
                ann = hm.getBeanType().getAnnotation(PublicEndpoint.class);
            }
            return Optional.ofNullable(ann);
        }).orElse(null);
    }

    private @Nullable String checkRole(HandlerMethod hm, LoginUser user, boolean needAdmin) {
        RequireRole ann = hm.getMethodAnnotation(RequireRole.class);
        if (ann == null) {
            ann = hm.getBeanType().getAnnotation(RequireRole.class);
        }
        if (ann == null) {
            return needAdmin ? "当前账号没有该操作权限" : null;
        }
        if (user.isClinicAdmin() && !ann.allowClinicAdmin()) {
            return "院区前台无权查看诊疗内容";
        }
        return user.matchesAny(ann.value()) ? null : "当前账号没有该操作权限";
    }

    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response, Object handler,
                                @Nullable Exception ex) {
        // 原因: 容器线程池会复用请求线程，preHandle 放行后无论正常返回或异常均须清理 ThreadLocal 身份
        UserContext.clear();
        ClinicContext.clear();
    }

    private void reject(HttpServletResponse response, int code, String msg) throws Exception {
        response.setStatus(HttpServletResponse.SC_OK);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        EmptyResult body = code == 403 ? EmptyResult.forbidden(msg) : EmptyResult.unauthorized(msg);
        response.getWriter().write(objectMapper.writeValueAsString(body));
    }
}
