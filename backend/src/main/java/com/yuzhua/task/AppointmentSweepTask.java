package com.yuzhua.task;

import com.yuzhua.common.TraceIdFilter;
import com.yuzhua.props.AppProperties;
import com.yuzhua.service.AppointmentService;
import com.yuzhua.service.PaymentRecovery;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;

import java.util.List;
import java.util.function.Predicate;

@Slf4j
@Component
@RequiredArgsConstructor
public class AppointmentSweepTask {

    private final AppointmentService appointmentService;
    private final SchedulerLease schedulerLease;
    private final AppProperties props;
    private final PaymentRecovery recovery;

    @Scheduled(fixedDelay = 5000, initialDelay = 2000)
    public void visitDeadlines() {
        TraceIdFilter.runWithTraceId(() -> withLease("appointment.visit-deadline", () ->
                recovery.missedVisits().forEach(recovery::process)));
    }

    @Scheduled(fixedDelay = 60_000, initialDelay = 30_000)
    public void expireUnpaid() {
        TraceIdFilter.runWithTraceId(() -> withLease("appointment.expire-unpaid", () ->
                sweep("未支付超时", appointmentService.unpaidOverdueIds(), appointmentService::expireOne)));
    }

    @Scheduled(cron = "0 30 0 * * ?")
    @EventListener(ApplicationReadyEvent.class)
    public void markMissed() {
        TraceIdFilter.runWithTraceId(() -> withLease("appointment.mark-missed", () ->
                sweep("未到诊标记", appointmentService.staleVisitIds(), appointmentService::markMissedOne)));
    }

    private void withLease(String name, Runnable action) {
        long ttlSeconds = props.getScheduler().getLeaseSeconds();
        if (!schedulerLease.tryAcquire(name, ttlSeconds)) {
            log.debug("定时任务租约被其他实例持有，本轮跳过：{}", name);
            return;
        }
        try {
            action.run();
        } finally {
            schedulerLease.release(name);
        }
    }

    private void sweep(String what, List<Long> ids, Predicate<Long> perOrder) {
        if (ids.isEmpty()) {
            return;
        }
        int done = 0;
        for (Long id : ids) {
            try {
                if (perOrder.test(id)) {
                    done++;
                }
            } catch (Exception e) {
                log.error("{}：处理预约 {} 失败，留给下一轮", what, id, e);
            }
        }
        if (done > 0) {
            log.info("{}：候选 {} 单，本次处理 {} 单", what, ids.size(), done);
        }
    }
}
