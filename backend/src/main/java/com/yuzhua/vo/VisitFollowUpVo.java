package com.yuzhua.vo;

import org.jspecify.annotations.Nullable;

import java.time.LocalDate;
import java.time.LocalDateTime;

public record VisitFollowUpVo(long appointmentId, String orderNo, String doctorName, @Nullable Long scheduleId,
                              LocalDate visitDate, int status, boolean checkedIn, @Nullable String actor,
                              @Nullable String note, @Nullable LocalDateTime updatedAt) {}
