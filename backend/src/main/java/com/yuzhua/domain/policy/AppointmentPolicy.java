package com.yuzhua.domain.policy;

import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.PayStatus;
import org.jspecify.annotations.Nullable;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.regex.Pattern;

public final class AppointmentPolicy {

    private AppointmentPolicy() {
    }

    private static final Pattern IDEM_KEY = Pattern.compile("[A-Za-z0-9._:-]{8,64}");

    public static @Nullable String validateIdempotencyKey(@Nullable String idemKey) {
        if (idemKey == null || idemKey.isBlank()) {
            return null;
        }
        String key = idemKey.trim();
        if (!IDEM_KEY.matcher(key).matches()) {
            throw new BizException("幂等键格式不正确");
        }
        return key;
    }


    public static boolean isPayExpired(@Nullable LocalDateTime createdAt, LocalDateTime now, int timeoutMinutes) {
        return createdAt != null && !now.isBefore(createdAt.plusMinutes(timeoutMinutes));
    }

    public static boolean isVisitOverdue(@Nullable AppointmentStatus status, @Nullable PayStatus payment,
                                         @Nullable LocalDate appointmentDate, LocalDate today) {
        return status == AppointmentStatus.PENDING && payment == PayStatus.PAID
                && appointmentDate != null && appointmentDate.isBefore(today);
    }

    public static void assertCanPay(@Nullable AppointmentStatus status) {
        if (status != AppointmentStatus.PENDING) {
            throw new BizException("当前状态不能支付");
        }
    }

    public static void assertCanCancel(@Nullable AppointmentStatus status) {
        if (status == AppointmentStatus.CANCELLED) {
            throw new BizException("该预约已取消");
        }
        if (status != AppointmentStatus.PENDING) {
            throw new BizException("已进入接诊流程，无法取消，请联系前台处理");
        }
    }

    public static void assertCanAccept(@Nullable AppointmentStatus status, @Nullable PayStatus payment) {
        if (status != AppointmentStatus.PENDING) {
            throw new BizException("只有待接诊的预约可以接诊");
        }
        if (payment != PayStatus.PAID) {
            throw new BizException("患者尚未支付，不能开始接诊");
        }
    }

    public static void assertCanFinish(@Nullable AppointmentStatus status) {
        if (status != AppointmentStatus.ACCEPTED) {
            throw new BizException("请先接诊再结束");
        }
    }
}
