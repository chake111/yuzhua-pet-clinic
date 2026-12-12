package com.yuzhua.dto;

import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.domain.enums.SchedulePeriod;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import org.jspecify.annotations.Nullable;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;

public record ScheduleForm(
        @NotNull(message = "请选择医生")
        Long doctorId,
        @NotNull(message = "请选择排班日期")
        LocalDate workDate,
        @NotNull(message = "请选择时段")
        SchedulePeriod period,
        @NotNull(message = "请选择开始时间")
        LocalTime startTime,
        @NotNull(message = "请选择结束时间")
        LocalTime endTime,
        @NotNull(message = "请填写号源数")
        @Min(value = 1, message = "号源数至少为 1")
        Integer totalNum,
        @Nullable EnableStatus status,
        @Nullable LocalDateTime bookingCutoff,
        @Nullable LocalDateTime checkinOpenAt,
        @Nullable LocalDateTime checkinDeadline
) {
    public ScheduleForm(Long doctorId, LocalDate workDate, SchedulePeriod period,
                            LocalTime startTime, LocalTime endTime, Integer totalNum, @Nullable EnableStatus status) {
        this(doctorId, workDate, period, startTime, endTime, totalNum, status, null, null, null);
    }
}
