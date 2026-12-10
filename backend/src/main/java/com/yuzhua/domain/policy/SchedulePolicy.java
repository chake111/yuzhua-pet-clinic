package com.yuzhua.domain.policy;

import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.SchedulePeriod;
import org.jspecify.annotations.Nullable;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Objects;
import java.util.Set;

public final class SchedulePolicy {

    private SchedulePolicy() {
    }

    private static final int MAX_BATCH_DAYS = 90;
    private static final int MORNING_START_HOUR = 8;
    private static final int MORNING_END_HOUR = 12;
    private static final int AFTERNOON_START_HOUR = 13;
    private static final int AFTERNOON_END_HOUR = 18;
    private static final int EVENING_START_HOUR = 18;
    private static final int EVENING_END_HOUR = 22;

    public static void assertBatchLimit(@Nullable LocalDate startDate, @Nullable LocalDate endDate) {
        if (startDate == null || endDate == null) {
            throw new BizException("请选择开始和结束日期");
        }
        if (startDate.isAfter(endDate)) {
            throw new BizException("开始日期不能晚于结束日期");
        }
        if (endDate.toEpochDay() - startDate.toEpochDay() + 1 > MAX_BATCH_DAYS) {
            throw new BizException("一次最多批量排 90 天");
        }
    }

    public static List<LocalDate> expandBatchDates(LocalDate startDate, LocalDate endDate,
                                                    Set<Integer> weekDays, LocalDate today) {
        return startDate.datesUntil(endDate.plusDays(1))
                .filter(date -> !date.isBefore(today) && weekDays.contains(date.getDayOfWeek().getValue()))
                .toList();
    }

    public static boolean isSlotBookable(LocalDate date, LocalTime end, LocalDate today, LocalTime now) {
        return date.isAfter(today) || (date.isEqual(today) && !now.isAfter(end));
    }

    public static void validatePeriod(@Nullable SchedulePeriod period) {
        if (period == null) {
            throw new BizException("时段只能是 1 上午 / 2 下午 / 3 夜间");
        }
    }

    public static void validateTimeRange(@Nullable SchedulePeriod period, @Nullable LocalTime start, @Nullable LocalTime end) {
        validatePeriod(period);
        validateTimeOrder(start, end);
        SchedulePeriod p = Objects.requireNonNull(period);
        LocalTime s = Objects.requireNonNull(start);
        LocalTime e = Objects.requireNonNull(end);
        LocalTime min = LocalTime.of(switch (p) {
            case MORNING -> MORNING_START_HOUR;
            case AFTERNOON -> AFTERNOON_START_HOUR;
            case EVENING -> EVENING_START_HOUR;
        }, 0);
        LocalTime max = LocalTime.of(switch (p) {
            case MORNING -> MORNING_END_HOUR;
            case AFTERNOON -> AFTERNOON_END_HOUR;
            case EVENING -> EVENING_END_HOUR;
        }, 0);
        if (s.isBefore(min) || e.isAfter(max)) {
            String label = switch (p) {
                case MORNING -> "上午";
                case AFTERNOON -> "下午";
                case EVENING -> "夜间";
            };
            throw new BizException(label + "排班时间须在 " + min + "–" + max + " 内");
        }
    }

    public static void validateTimeOrder(@Nullable LocalTime start, @Nullable LocalTime end) {
        if (start == null || end == null || !start.isBefore(end)) {
            throw new BizException("结束时间必须晚于开始时间");
        }
    }
}
