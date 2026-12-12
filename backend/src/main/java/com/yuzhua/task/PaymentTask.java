package com.yuzhua.task;

import com.yuzhua.service.PaymentRecovery;
import com.yuzhua.service.PaymentRecovery.Job;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;

@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "yuzhua.payment.enabled", havingValue = "true")
public class PaymentTask {
    private static final int WORKERS = 4;
    private static final int LEASE_SECONDS = 4;
    private static final String LEASE = "payment.recovery";
    private final SchedulerLease leases;
    private final PaymentRecovery recovery;
    private final Semaphore refundWorkers = new Semaphore(WORKERS);
    private final Semaphore paymentWorkers = new Semaphore(WORKERS);
    private final Set<Job> busy = ConcurrentHashMap.newKeySet();

    @Scheduled(fixedDelay = 2000, initialDelay = 1000)
    public void tick() {
        if (!leases.tryAcquire(LEASE, LEASE_SECONDS)) {
            return;
        }
        try {
            recovery.dues().forEach(recovery::process);
            dispatch(recovery.refunds(), refundWorkers);
            dispatch(recovery.paymentChecks(), paymentWorkers);
        } finally {
            leases.release(LEASE);
        }
    }

    private void dispatch(List<Job> jobs, Semaphore pool) {
        for (var job : jobs) {
            if (!pool.tryAcquire()) {
                break;
            }
            if (!busy.add(job)) {
                pool.release();
                continue;
            }
            Thread.startVirtualThread(() -> {
                try {
                    recovery.process(job);
                } finally {
                    busy.remove(job);
                    pool.release();
                }
            });
        }
    }
}
