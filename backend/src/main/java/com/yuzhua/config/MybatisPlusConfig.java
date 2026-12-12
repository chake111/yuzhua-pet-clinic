package com.yuzhua.config;

import com.baomidou.mybatisplus.annotation.DbType;
import com.baomidou.mybatisplus.core.handlers.MetaObjectHandler;
import com.baomidou.mybatisplus.extension.plugins.MybatisPlusInterceptor;
import com.baomidou.mybatisplus.extension.plugins.inner.BlockAttackInnerInterceptor;
import com.baomidou.mybatisplus.extension.plugins.inner.PaginationInnerInterceptor;
import com.baomidou.mybatisplus.extension.plugins.handler.TenantLineHandler;
import com.baomidou.mybatisplus.extension.plugins.inner.TenantLineInnerInterceptor;
import com.yuzhua.security.ClinicContext;
import net.sf.jsqlparser.expression.Expression;
import net.sf.jsqlparser.expression.LongValue;
import org.apache.ibatis.reflection.MetaObject;
import org.jspecify.annotations.Nullable;
import org.springframework.util.ConcurrentLruCache;

import java.util.Locale;
import java.util.Set;
import org.mybatis.spring.annotation.MapperScan;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;

@Configuration
@MapperScan("com.yuzhua.mapper")
public class MybatisPlusConfig {

    @Bean
    public MybatisPlusInterceptor mybatisPlusInterceptor() {
        MybatisPlusInterceptor interceptor = new MybatisPlusInterceptor();
        interceptor.addInnerInterceptor(new ScopeInterceptor(false));
        interceptor.addInnerInterceptor(new ScopeInterceptor(true));
        PaginationInnerInterceptor page = new PaginationInnerInterceptor(DbType.MYSQL);
        // 原因: pageNum 超出总页数时不回查最后一页，避免额外无效查询
        page.setOverflow(false);
        page.setMaxLimit(200L);
        interceptor.addInnerInterceptor(page);
        // 原因: 拦截无 WHERE 条件的 update/delete，防止误操作全表修改
        interceptor.addInnerInterceptor(new BlockAttackInnerInterceptor());
        return interceptor;
    }

    // 只复用同一作用域内改写后的只读 SQL，参数绑定、权限校验和数据库读取仍逐次执行。
    private static final class ScopeInterceptor extends TenantLineInnerInterceptor {
        private static final int MAX_SQL_LENGTH = 4096;
        private final boolean clinic;
        private record ScopedSql(long workspace, @Nullable Long clinic, String sql) {}

        private final ConcurrentLruCache<ScopedSql, String> selects =
                new ConcurrentLruCache<>(256, key -> super.parserSingle(key.sql(), null));

        private ScopeInterceptor(boolean clinic) {
            super(new ScopeLine(clinic));
            this.clinic = clinic;
        }

        @Override
        public String parserSingle(String sql, @Nullable Object context) {
            if (context != null || sql.length() > MAX_SQL_LENGTH
                    || !sql.startsWith("SELECT ")) {
                return super.parserSingle(sql, context);
            }
            Long branch = ClinicContext.clinicId();
            if (clinic && branch == null) {
                // 无院区上下文时 ScopeLine 对所有表均忽略院区条件，保留上一层的空间条件。
                return sql;
            }
            return selects.get(new ScopedSql(ClinicContext.workspaceId(), branch, sql));
        }
    }

    private record ScopeLine(boolean clinic) implements TenantLineHandler {
        private static final Set<String> BRANCH = Set.of("doctor", "doctor_schedule", "appointment", "consult_session",
                "medical_record", "doctor_review", "notice");
        private static final Set<String> GLOBAL = Set.of("scheduler_lease", "demo_workspace", "dual");

        @Override
        public String getTenantIdColumn() {
            return clinic ? "clinic_id" : "workspace_id";
        }

        @Override
        public Expression getTenantId() {
            Long id = ClinicContext.clinicId();
            return new LongValue(clinic && id != null ? id : ClinicContext.workspaceId());
        }

        @Override
        public boolean ignoreTable(String name) {
            String table = name.replace("`", "").toLowerCase(Locale.ROOT);
            return clinic ? ClinicContext.clinicId() == null || !BRANCH.contains(table) : GLOBAL.contains(table);
        }
    }

    @Component
    public static class TimeFillHandler implements MetaObjectHandler {

        @Override
        public void insertFill(MetaObject metaObject) {
            LocalDateTime now = LocalDateTime.now();
            strictInsertFill(metaObject, "createTime", LocalDateTime.class, now);
            strictInsertFill(metaObject, "updateTime", LocalDateTime.class, now);
        }

        @Override
        public void updateFill(MetaObject metaObject) {
            strictUpdateFill(metaObject, "updateTime", LocalDateTime.class, LocalDateTime.now());
        }
    }
}
