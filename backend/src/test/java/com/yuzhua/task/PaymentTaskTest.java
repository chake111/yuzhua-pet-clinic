package com.yuzhua.task;

import com.yuzhua.service.PaymentRecovery;
import com.yuzhua.service.PaymentRecovery.Job;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PaymentTaskTest {
    @Test
    void leaseAndParallelDispatchProtectTheHardDeadline() throws Exception {
        var recovery = mock(PaymentRecovery.class);
        var leases = mock(SchedulerLease.class);
        var task = new PaymentTask(leases, recovery);
        task.tick();
        verify(recovery, never()).dues();
        when(leases.tryAcquire(eq("payment.recovery"), anyLong())).thenReturn(true);
        var expire = new Job(1L, 1L, "EXPIRE", "1");
        var refund = new Job(1L, 1L, "REFUND", "R1");
        var check = new Job(1L, 1L, "PAYMENT", "P1");
        when(recovery.dues()).thenReturn(List.of(expire));
        when(recovery.refunds()).thenReturn(List.of(refund));
        when(recovery.paymentChecks()).thenReturn(List.of(check));
        var start = new CountDownLatch(2);
        var done = new CountDownLatch(1);
        doAnswer(inv -> {
            if (inv.getArgument(0) != expire) {
                start.countDown();
                done.await(5, TimeUnit.SECONDS);
            }
            return null;
        }).when(recovery).process(any());
        try {
            task.tick();
            assertTrue(start.await(5, TimeUnit.SECONDS));
            task.tick();
            verify(recovery, times(2)).process(expire);
            verify(recovery).process(refund);
            verify(recovery).process(check);
            verify(leases, times(2)).release("payment.recovery");
        } finally {
            done.countDown();
        }
    }

    @Test
    void queueFailureRetainsTheDurableEventWithoutNetworkCalls() {
        var leases = mock(SchedulerLease.class);
        var events = mock(PaymentRecovery.class);
        var task = new PaymentOutboxTask(leases, events);
        task.tick();
        verify(leases, timeout(5000)).tryAcquire(eq("payment.publish"), anyLong());
        when(leases.tryAcquire(eq("payment.publish"), anyLong())).thenReturn(true);
        when(events.pendingEvents()).thenReturn(List.of("EXPIRE-901"));
        try (var ignored = org.mockito.Mockito.mockConstruction(com.rabbitmq.client.ConnectionFactory.class,
                (factory, context) -> when(factory.newConnection()).thenThrow(new java.io.IOException("offline")))) {
            ReflectionTestUtils.invokeMethod(task, "publish");
        }
        verify(events).failed("EXPIRE-901");
        verify(events, never()).sent(any());
        verify(leases).release("payment.publish");
    }
}
