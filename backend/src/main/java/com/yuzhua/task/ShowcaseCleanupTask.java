package com.yuzhua.task;

import com.yuzhua.service.ShowcaseService;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "YUZHUA_SHOWCASE_ENABLED", havingValue = "true")
@RequiredArgsConstructor
public class ShowcaseCleanupTask {
    private static final String LEASE = "showcase-cleanup";
    private static final int LEASE_SECONDS = 240;
    private final SchedulerLease lease;
    private final ShowcaseService showcase;

    @Scheduled(fixedDelayString = "PT10M")
    public void removeExpiredSamples() {
        if (!lease.tryAcquire(LEASE, LEASE_SECONDS)) return;
        try {
            showcase.purgeExpired();
        } finally {
            lease.release(LEASE);
        }
    }
}
