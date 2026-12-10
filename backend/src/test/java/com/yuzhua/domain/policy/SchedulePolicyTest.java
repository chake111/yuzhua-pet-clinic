package com.yuzhua.domain.policy;

import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.SchedulePeriod;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SchedulePolicyTest {

    @Test
    void timeWindowsIncludeTheirBoundariesWithoutAllowingEmptyOrReversedSlots() {
        assertWindow(SchedulePeriod.MORNING, 8, 12);
        assertWindow(SchedulePeriod.AFTERNOON, 13, 18);
        assertWindow(SchedulePeriod.EVENING, 18, 22);
        LocalTime nine = LocalTime.of(9, 0);
        assertThatThrownBy(() -> SchedulePolicy.validateTimeRange(null, nine, nine.plusHours(1)))
                .isInstanceOf(BizException.class).hasMessageContaining("时段");
        assertThatThrownBy(() -> SchedulePolicy.validateTimeRange(SchedulePeriod.MORNING, nine, nine))
                .isInstanceOf(BizException.class).hasMessageContaining("晚于");
        assertThatThrownBy(() -> SchedulePolicy.validateTimeOrder(null, nine))
                .isInstanceOf(BizException.class);
        assertThatThrownBy(() -> SchedulePolicy.validateTimeOrder(nine, null))
                .isInstanceOf(BizException.class);
        assertThatThrownBy(() -> SchedulePolicy.validateTimeOrder(nine, nine.minusMinutes(1)))
                .isInstanceOf(BizException.class);
    }

    @Test
    void batchLimitIsInclusiveAndExpansionSkipsPastDatesAndUnselectedWeekdays() {
        LocalDate day = LocalDate.of(2026, 12, 10);
        SchedulePolicy.assertBatchLimit(day, day);
        SchedulePolicy.assertBatchLimit(day, day.plusDays(89));
        assertThatThrownBy(() -> SchedulePolicy.assertBatchLimit(day, day.plusDays(90)))
                .isInstanceOf(BizException.class).hasMessageContaining("90 天");
        assertThatThrownBy(() -> SchedulePolicy.assertBatchLimit(day, day.minusDays(1)))
                .isInstanceOf(BizException.class).hasMessageContaining("不能晚于");
        assertThatThrownBy(() -> SchedulePolicy.assertBatchLimit(null, day)).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> SchedulePolicy.assertBatchLimit(day, null)).isInstanceOf(BizException.class);
        assertThat(SchedulePolicy.expandBatchDates(day.minusWeeks(1), day.plusWeeks(1), Set.of(4), day))
                .containsExactly(day, day.plusWeeks(1));
    }

    @Test
    void sameDaySlotStaysBookableThroughItsEndTime() {
        LocalDate today = LocalDate.of(2026, 12, 10);
        LocalTime end = LocalTime.NOON;
        assertThat(SchedulePolicy.isSlotBookable(today.minusDays(1), end, today, end.minusMinutes(1))).isFalse();
        assertThat(SchedulePolicy.isSlotBookable(today, end, today, end)).isTrue();
        assertThat(SchedulePolicy.isSlotBookable(today, end, today, end.plusNanos(1))).isFalse();
        assertThat(SchedulePolicy.isSlotBookable(today.plusDays(1), end, today, end.plusHours(4))).isTrue();
    }

    private static void assertWindow(SchedulePeriod period, int from, int to) {
        LocalTime start = LocalTime.of(from, 0);
        LocalTime end = LocalTime.of(to, 0);
        SchedulePolicy.validateTimeRange(period, start, end);
        assertThatThrownBy(() -> SchedulePolicy.validateTimeRange(period, start.minusMinutes(1), end))
                .isInstanceOf(BizException.class);
        assertThatThrownBy(() -> SchedulePolicy.validateTimeRange(period, start, end.plusMinutes(1)))
                .isInstanceOf(BizException.class);
    }
}
