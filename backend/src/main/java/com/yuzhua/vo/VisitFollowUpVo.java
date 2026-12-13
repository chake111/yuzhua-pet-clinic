package com.yuzhua.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import org.jspecify.annotations.Nullable;

import java.time.LocalDate;
import java.time.LocalDateTime;

public record VisitFollowUpVo(long appointmentId, String orderNo, String doctorName, @Nullable Long scheduleId,
                              LocalDate visitDate, int status, boolean checkedIn, @Nullable String actor,
                              @Nullable String note, @Nullable LocalDateTime updatedAt,
                              @Schema(description = "本次停诊已登记联系结果", requiredMode = Schema.RequiredMode.NOT_REQUIRED)
                              @Nullable Boolean contactRecorded) {}
