package com.yuzhua.task;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.yuzhua.props.AppProperties;
import com.yuzhua.service.AppointmentService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.slf4j.LoggerFactory;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 清扫任务的租约语义：抢不到就整轮跳过，抢到才扫描，异常不能阻止释放。
 * 纯 Mockito，不启 Spring，也不碰真实数据库。
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class AppointmentSweepTaskTest {

    @Mock
    private AppointmentService appointmentService;
    @Mock
    private SchedulerLease schedulerLease;
    @Mock
    private AppProperties props;
    @Mock
    private AppProperties.Scheduler schedulerConfig;

    private AppointmentSweepTask task;
    private Logger taskLogger;
    private Level previousLevel;
    private ListAppender<ILoggingEvent> logAppender;

    @BeforeEach
    void setUp() {
        task = new AppointmentSweepTask(appointmentService, schedulerLease, props,
                org.mockito.Mockito.mock(com.yuzhua.service.PaymentRecovery.class));
        when(props.getScheduler()).thenReturn(schedulerConfig);
        when(schedulerConfig.getLeaseSeconds()).thenReturn(300L);
        taskLogger = (Logger) LoggerFactory.getLogger(AppointmentSweepTask.class);
        previousLevel = taskLogger.getLevel();
        taskLogger.setLevel(Level.INFO);
        logAppender = new ListAppender<>();
        logAppender.start();
        taskLogger.addAppender(logAppender);
    }

    @AfterEach
    void tearDown() {
        taskLogger.detachAppender(logAppender);
        taskLogger.setLevel(previousLevel);
        logAppender.stop();
    }

    @Test
    void expireUnpaidSkipsWholeRoundWhenLeaseNotAcquired() {
        when(schedulerLease.tryAcquire("appointment.expire-unpaid", 300L)).thenReturn(false);

        task.expireUnpaid();

        verify(appointmentService, never()).unpaidOverdueIds();
        verify(appointmentService, never()).expireOne(anyLong());
        verify(schedulerLease, never()).release(anyString());
    }

    @Test
    void expireUnpaidProcessesCandidatesAndReleasesLease() {
        when(schedulerLease.tryAcquire("appointment.expire-unpaid", 300L)).thenReturn(true);
        when(appointmentService.unpaidOverdueIds()).thenReturn(List.of(11L, 12L));
        when(appointmentService.expireOne(anyLong())).thenReturn(true);

        task.expireUnpaid();

        verify(appointmentService).expireOne(11L);
        verify(appointmentService).expireOne(12L);
        verify(schedulerLease, times(1)).release("appointment.expire-unpaid");
    }

    @Test
    void expireUnpaidContinuesAfterSingleOrderFailureAndStillReleases() {
        when(schedulerLease.tryAcquire("appointment.expire-unpaid", 300L)).thenReturn(true);
        when(appointmentService.unpaidOverdueIds()).thenReturn(List.of(21L, 22L));
        when(appointmentService.expireOne(21L)).thenThrow(new RuntimeException("boom"));
        when(appointmentService.expireOne(22L)).thenReturn(true);

        assertThatCode(task::expireUnpaid).doesNotThrowAnyException();

        verify(appointmentService).expireOne(21L);
        verify(appointmentService).expireOne(22L);
        verify(schedulerLease, times(1)).release("appointment.expire-unpaid");
    }

    @Test
    void markMissedUsesItsOwnLeaseAndReleases() {
        when(schedulerLease.tryAcquire("appointment.mark-missed", 300L)).thenReturn(true);
        when(appointmentService.staleVisitIds()).thenReturn(List.of(31L));
        when(appointmentService.markMissedOne(31L)).thenReturn(true);

        task.markMissed();

        verify(appointmentService).markMissedOne(31L);
        verify(schedulerLease, times(1)).release("appointment.mark-missed");
    }

    @Test
    void markMissedSkipsWhenLeaseNotAcquired() {
        when(schedulerLease.tryAcquire("appointment.mark-missed", 300L)).thenReturn(false);

        task.markMissed();

        verify(appointmentService, never()).staleVisitIds();
        verify(appointmentService, never()).markMissedOne(anyLong());
        verify(schedulerLease, never()).release(anyString());
    }

    @Test
    void sweepLogsExactProcessedCountAndSkipsInfoLogWhenZeroDoneOrEmpty() {
        when(schedulerLease.tryAcquire("appointment.expire-unpaid", 300L)).thenReturn(true);
        when(appointmentService.unpaidOverdueIds()).thenReturn(List.of());

        task.expireUnpaid();

        assertThat(infoMessages()).isEmpty();
        verify(schedulerLease, times(1)).release("appointment.expire-unpaid");

        logAppender.list.clear();
        when(appointmentService.unpaidOverdueIds()).thenReturn(List.of(41L, 42L));
        when(appointmentService.expireOne(41L)).thenReturn(false);
        when(appointmentService.expireOne(42L)).thenReturn(false);

        task.expireUnpaid();

        assertThat(infoMessages()).isEmpty();

        logAppender.list.clear();
        when(appointmentService.expireOne(41L)).thenReturn(true);
        when(appointmentService.expireOne(42L)).thenReturn(false);

        task.expireUnpaid();

        assertThat(infoMessages()).containsExactly("未支付超时：候选 2 单，本次处理 1 单");
    }

    private List<String> infoMessages() {
        return logAppender.list.stream()
                .filter(e -> e.getLevel() == Level.INFO)
                .map(ILoggingEvent::getFormattedMessage)
                .toList();
    }
}