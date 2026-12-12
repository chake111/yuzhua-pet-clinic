package com.yuzhua.config;

import com.baomidou.mybatisplus.extension.plugins.inner.TenantLineInnerInterceptor;
import com.yuzhua.security.ClinicContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

class MybatisScopeTest {
    private static final String SELECT = "SELECT id FROM doctor WHERE status = ?";
    private final MybatisPlusConfig config = new MybatisPlusConfig();
    private final TenantLineInnerInterceptor workspace = scope(0);
    private final TenantLineInnerInterceptor clinic = scope(1);

    private TenantLineInnerInterceptor scope(int index) {
        return (TenantLineInnerInterceptor) config.mybatisPlusInterceptor().getInterceptors().get(index);
    }

    @AfterEach
    void clear() {
        ClinicContext.clear();
    }

    private String query(String sql) {
        return clinic.parserSingle(workspace.parserSingle(sql, null), null);
    }

    @Test
    void alternatingScopesNeverReuseAnotherVisitorsPredicates() {
        ClinicContext.set(12, 34L);
        String first = query(SELECT);
        assertThat(first).contains("workspace_id = 12", "clinic_id = 34", "status = ?");
        ClinicContext.set(12, 56L);
        assertThat(query(SELECT)).contains("clinic_id = 56").doesNotContain("clinic_id = 34");
        ClinicContext.set(78, null);
        assertThat(query(SELECT)).contains("workspace_id = 78").doesNotContain("clinic_id");
        ClinicContext.clear();
        assertThat(query(SELECT)).endsWith("workspace_id = 1");
        ClinicContext.set(12, 34L);
        assertThat(query(SELECT)).isEqualTo(first);
        assertThat(query(SELECT + " AND id = ?")).contains("AND id = ?", "workspace_id = 12", "clinic_id = 34");
    }

    @Test
    void evictionAndConcurrentLookupsKeepTheCorrectScope() throws Exception {
        try (var pool = Executors.newFixedThreadPool(4)) {
            var results = IntStream.range(0, 320).mapToObj(i -> pool.submit(() -> {
                try {
                    long space = 1000L + i;
                    long branch = 2000L + i;
                    ClinicContext.set(space, branch);
                    String sql = query(SELECT);
                    assertThat(sql).contains("workspace_id = " + space, "clinic_id = " + branch);
                    assertThat(query(SELECT)).isEqualTo(sql);
                    return space;
                } finally {
                    ClinicContext.clear();
                }
            })).toList();
            for (int i = 0; i < results.size(); i++) {
                assertThat(results.get(i).get()).isEqualTo(1000L + i);
            }
        }
    }

    @Test
    void bypassesStillApplyTenantFiltersAndWritesAreParsedNormally() {
        ClinicContext.set(27, 18L);
        assertThat(query("select id from doctor")).contains("workspace_id = 27", "clinic_id = 18");
        assertThat(query("SELECT id FROM doctor WHERE id IN (" + "?, ".repeat(1500) + "?)"))
                .contains("workspace_id = 27", "clinic_id = 18");
        assertThat(query("SELECT id FROM pet")).contains("workspace_id = 27").doesNotContain("clinic_id");
        assertThat(query("SELECT id FROM demo_workspace")).doesNotContain("workspace_id", "clinic_id");
        String update = workspace.parserMulti("UPDATE doctor SET status = ? WHERE id = ?", null);
        assertThat(clinic.parserMulti(update, null)).contains("workspace_id = 27", "clinic_id = 18");
    }
}
