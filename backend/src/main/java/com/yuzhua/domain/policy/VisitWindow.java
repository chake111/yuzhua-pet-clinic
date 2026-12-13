package com.yuzhua.domain.policy;

import com.yuzhua.common.BizException;
import org.jspecify.annotations.Nullable;

import java.time.LocalDateTime;
import java.util.Objects;

public record VisitWindow(LocalDateTime cutoff, LocalDateTime open, LocalDateTime deadline) {
    private static final int BOOKING_LEAD = 60;
    private static final int CHECKIN_LEAD = 30;
    private static final int CHECKIN_RESERVE = 20;
    public static final int PAYMENT_MINUTES = 30;
    public static final int VERIFICATION_MINUTES = 2;

    public static VisitWindow of(LocalDateTime start, LocalDateTime end, @Nullable LocalDateTime cutoff,
                                 @Nullable LocalDateTime open, @Nullable LocalDateTime deadline) {
        return new VisitWindow(Objects.requireNonNullElse(cutoff, end.minusMinutes(BOOKING_LEAD)),
                Objects.requireNonNullElse(open, start.minusMinutes(CHECKIN_LEAD)),
                Objects.requireNonNullElse(deadline, end.minusMinutes(CHECKIN_RESERVE)));
    }

    public void validate(LocalDateTime end, long travelMinutes) {
        if (travelMinutes < 0 || !open.isBefore(deadline) || deadline.isAfter(end)) {
            throw new BizException("请核对报到窗口，截止时间不能晚于门诊结束");
        }
        if (cutoff.plusMinutes(PAYMENT_MINUTES + VERIFICATION_MINUTES + travelMinutes).isAfter(deadline)) {
            throw new BizException("预约截止与报到截止之间需预留支付、核实和到院时间");
        }
    }

    public boolean bookable(LocalDateTime now) {
        return now.isBefore(cutoff);
    }

    public static void requireOpen(@Nullable LocalDateTime open, @Nullable LocalDateTime deadline, LocalDateTime now) {
        if (open == null || deadline == null || now.isBefore(open) || !now.isBefore(deadline)) {
            throw new BizException("当前不在报到时间内，请核对预约信息");
        }
    }
}
