package com.yuzhua.vo;

import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.CancelSource;
import com.yuzhua.domain.enums.ConsultType;
import com.yuzhua.domain.enums.PayStatus;
import com.yuzhua.domain.enums.SchedulePeriod;
import io.swagger.v3.oas.annotations.media.Schema;
import org.jspecify.annotations.Nullable;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;

public record AppointmentVo(
        Long id,
        String orderNo,
        Long userId,
        Long petId,
        Long doctorId,
        Long departmentId,
        @Nullable Long scheduleId,
        @Nullable ConsultType consultType,
        LocalDate appointmentDate,
        @Nullable SchedulePeriod period,
        @Nullable LocalTime startTime,
        @Nullable LocalTime endTime,
        @Nullable Integer queueNo,
        @Nullable String symptom,
        @Nullable String images,
        @Nullable BigDecimal amount,
        @Nullable PayStatus payStatus,
        @Nullable LocalDateTime payTime,
        @Nullable String payType,
        @Nullable AppointmentStatus status,
        @Nullable LocalDateTime acceptTime,
        @Nullable LocalDateTime finishTime,
        @Nullable String cancelReason,
        @Nullable LocalDateTime cancelTime,
        @Nullable CancelSource cancelBy,
        @Nullable Integer isReviewed,
        @Nullable LocalDateTime createTime,
        @Nullable String petName,
        @Nullable String petSpecies,
        @Nullable String petBreed,
        @Nullable String petAvatar,
        @Nullable String doctorName,
        @Nullable String doctorTitle,
        @Nullable String doctorAvatar,
        @Nullable String departmentName,
        @Nullable LocalDateTime payDeadline,
        @Nullable Long recordId,
        @Nullable String userNickname,
        @Nullable String userPhone,
        @Nullable LocalDateTime bookingCutoff,
        @Nullable LocalDateTime checkinOpenAt,
        @Nullable LocalDateTime checkinDeadline,
        @Nullable LocalDateTime checkedInAt,
        String checkinStatus,
        @Nullable String refundStatus,
        @Nullable String paymentState,
        boolean paymentEnabled,
        @Nullable Long serviceItemId,
        LocalDateTime serverTime,
        @Schema(description = "院方配置的支付渠道", allowableValues = {"MOCK", "ALIPAY", "UNAVAILABLE"},
                requiredMode = Schema.RequiredMode.NOT_REQUIRED)
        @Nullable String paymentChannel,
        @Nullable Long clinicId,
        @Nullable String clinicName,
        @Nullable String addressSnapshot,
        @Nullable String currentAddress,
        @Nullable String clinicPhone,
        @Nullable String serviceName,
        @Schema(description = "已到院的预约需由院方完成停诊交接", requiredMode = Schema.RequiredMode.NOT_REQUIRED)
        @Nullable Boolean handoverPending
) {
}
