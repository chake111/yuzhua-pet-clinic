package com.yuzhua.task;

import com.yuzhua.security.WorkspaceRegistry;
import com.yuzhua.service.DemoWorkspaceService;
import com.yuzhua.service.WorkspaceCleanup;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@ConditionalOnProperty(name = "yuzhua.demo.enabled", havingValue = "true")
@RequiredArgsConstructor
public class DemoExpiryTask {
    private static final String LEASE = "demo.cleanup";
    private static final long LEASE_SECONDS = 60;
    private final SchedulerLease leases;
    private final DemoWorkspaceService service;
    private final WorkspaceCleanup cleanup;
    private final JdbcTemplate db;

    @Scheduled(fixedDelayString = "${yuzhua.demo.cleanup-ms:30000}")
    public void sweep() {
        if (!leases.tryAcquire(LEASE, LEASE_SECONDS)) {
            return;
        }
        try {
            db.query("SELECT id,state FROM demo_workspace WHERE id>1 AND NOT (" + WorkspaceRegistry.ACTIVE
                    + ") ORDER BY id", rs -> {
                long workspace = rs.getLong(1);
                try {
                    if ("ACTIVE".equals(rs.getString(2))) {
                        service.expire(workspace);
                    }
                    cleanup.reconcile(workspace);
                } catch (RuntimeException ex) {
                    log.warn("演示空间 {} 暂未清理，等待重试", workspace, ex);
                }
            });
        } finally {
            leases.release(LEASE);
        }
    }
}
