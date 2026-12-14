package com.yuzhua.config;

import com.yuzhua.common.BizException;
import com.yuzhua.coordination.RedisLink;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import io.lettuce.core.ScriptOutputType;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/** 各入口独立计数。认证后使用账号，游客使用容器解析的来源地址。 */
@Configuration
@RequiredArgsConstructor
public class RateLimitConfig implements WebMvcConfigurer, HandlerInterceptor {
    private static final int TOO_MANY = 429;
    private static final int ORDER = 1000;
    private static final long WINDOW = 60_000L;
    private static final String COUNT = """
            local n = redis.call('incr',KEYS[1])
            if n == 1 then redis.call('expire',KEYS[1],65) end
            return n
            """;
    private enum Bucket {
        LOGIN(30), UPLOAD(60), BOOK(40), SHOWCASE(60);
        private final int limit;
        Bucket(int limit) {
            this.limit = limit;
        }
    }
    private final RedisLink redis;
    private final Map<String, AtomicInteger> local = new ConcurrentHashMap<>();
    private volatile long currentMinute;
    @Value("${YUZHUA_RATE_LIMIT_ENABLED:false}")
    private boolean enabled;

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        if (enabled) {
            registry.addInterceptor(this).order(ORDER).addPathPatterns(
                    "/common/demo/{role}/login", "/common/upload", "/common/upload/presign",
                    "/admin/**", "/client/**");
        }
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (!"POST".equals(request.getMethod())) {
            return true;
        }
        String path = request.getRequestURI();
        if (ClinicContext.workspaceId() > 1) {
            check(ClinicContext.workspaceId(), Bucket.SHOWCASE, request.getRemoteAddr());
        }
        if (!path.endsWith("/login") && !path.contains("/common/upload") && !path.endsWith("/client/appointment")) {
            return true;
        }
        Bucket bucket = path.endsWith("/login") ? Bucket.LOGIN
                : path.contains("/common/upload") ? Bucket.UPLOAD : Bucket.BOOK;
        LoginUser user = UserContext.get();
        String actor = user == null ? request.getRemoteAddr() : user.getTyp() + ":" + user.getId();
        check(ClinicContext.workspaceId(), bucket, actor);
        return true;
    }

    private void check(long workspace, Bucket bucket, String actor) {
        long minute = System.currentTimeMillis() / WINDOW;
        String key = "yz:rate:" + workspace + ":" + bucket + ":" + actor + ":" + minute;
        Long count = redis.execute(cmd -> cmd.eval(COUNT, ScriptOutputType.INTEGER, new String[]{key}));
        if ((count == null ? increment(key, minute) : count) > bucket.limit) {
            throw new BizException(TOO_MANY, "操作过于频繁，请稍后再试");
        }
    }

    private synchronized long increment(String key, long minute) {
        if (minute > currentMinute) {
            local.clear();
            currentMinute = minute;
        }
        return local.computeIfAbsent(key, ignored -> new AtomicInteger()).incrementAndGet();
    }
}
