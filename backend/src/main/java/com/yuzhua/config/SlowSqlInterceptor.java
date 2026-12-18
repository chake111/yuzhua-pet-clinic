package com.yuzhua.config;

import com.yuzhua.props.AppProperties;
import lombok.extern.slf4j.Slf4j;
import org.apache.ibatis.cache.CacheKey;
import org.apache.ibatis.executor.Executor;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.plugin.Interceptor;
import org.apache.ibatis.plugin.Intercepts;
import org.apache.ibatis.plugin.Invocation;
import org.apache.ibatis.plugin.Signature;
import org.apache.ibatis.session.ResultHandler;
import org.apache.ibatis.session.RowBounds;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import java.util.function.LongSupplier;

@Slf4j
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
@Intercepts({
        @Signature(type = Executor.class, method = "query",
                args = {MappedStatement.class, Object.class, RowBounds.class, ResultHandler.class}),
        @Signature(type = Executor.class, method = "query",
                args = {MappedStatement.class, Object.class, RowBounds.class, ResultHandler.class,
                        CacheKey.class, BoundSql.class}),
        @Signature(type = Executor.class, method = "update",
                args = {MappedStatement.class, Object.class})
})
public class SlowSqlInterceptor implements Interceptor {

    private static final long NANOS_PER_MILLI = 1_000_000L;

    private final AppProperties appProperties;
    private final LongSupplier nanoClock;

    @Autowired
    public SlowSqlInterceptor(AppProperties appProperties) {
        this(appProperties, System::nanoTime);
    }

    SlowSqlInterceptor(AppProperties appProperties, LongSupplier nanoClock) {
        this.appProperties = appProperties;
        this.nanoClock = nanoClock;
    }

    @Override
    public Object intercept(Invocation invocation) throws Throwable {
        long thresholdMs = appProperties.getObservability().getSlowSqlThresholdMs();
        if (thresholdMs <= 0) {
            return invocation.proceed();
        }

        MappedStatement mappedStatement = (MappedStatement) invocation.getArgs()[0];
        long startNanos = nanoClock.getAsLong();
        boolean failed = false;
        try {
            return invocation.proceed();
        } catch (Throwable t) {
            failed = true;
            throw t;
        } finally {
            long elapsedMs = (nanoClock.getAsLong() - startNanos) / NANOS_PER_MILLI;
            if (elapsedMs >= thresholdMs) {
                log.warn("慢 SQL statement={} type={} elapsed={}ms failed={}",
                        mappedStatement.getId(), mappedStatement.getSqlCommandType(), elapsedMs, failed);
            }
        }
    }
}