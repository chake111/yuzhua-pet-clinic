package com.yuzhua.vo;

import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.domain.enums.SchedulePeriod;
import org.jspecify.annotations.Nullable;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;

public record ScheduleVo(
        Long id,
        Long doctorId,
        LocalDate workDate,
        SchedulePeriod period,
        LocalTime startTime,
        LocalTime endTime,
        @Nullable Integer totalNum,
        @Nullable Integer remainNum,
        @Nullable Integer lastQueueNo,
        @Nullable EnableStatus status,
        @Nullable LocalDateTime createTime,
        @Nullable String doctorName,
        @Nullable String doctorTitle,
        @Nullable String doctorAvatar,
        @Nullable Long departmentId,
        @Nullable String departmentName,
        @Nullable BigDecimal consultationFee,
        @Nullable Boolean doctorAvailable,
        @Nullable Long refNum,
        @Nullable LocalDateTime bookingCutoff,
        @Nullable LocalDateTime checkinOpenAt,
        @Nullable LocalDateTime checkinDeadline,
        @Nullable LocalDateTime clinicCancelledAt,
        LocalDateTime serverTime,
        @Nullable String conditionVersion,
        @Nullable Long clinicId,
        @Nullable String clinicAddress
) {
}
