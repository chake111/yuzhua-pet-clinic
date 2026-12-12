package com.yuzhua.task;

import com.yuzhua.service.FileCleanup;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "yuzhua.storage.enabled", havingValue = "true")
public class FileCleanupTask {
    private static final String LEASE = "file-cleanup";
    private static final int LEASE_SECONDS = 240;
    private final SchedulerLease lease;
    private final FileCleanup files;

    @Scheduled(fixedDelayString = "PT5M")
    public void cleanup() {
        if (!lease.tryAcquire(LEASE, LEASE_SECONDS)) return;
        try {
            files.sweep();
        } finally {
            lease.release(LEASE);
        }
    }
}
