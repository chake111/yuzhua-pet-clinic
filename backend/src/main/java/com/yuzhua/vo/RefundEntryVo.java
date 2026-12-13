package com.yuzhua.vo;

import org.jspecify.annotations.Nullable;

import java.math.BigDecimal;
import java.time.LocalDateTime;

public record RefundEntryVo(long appointmentId, String orderNo, String channel, String payNo, String refundNo,
                            BigDecimal amount, String status, String reason, LocalDateTime paidAt,
                            @Nullable LocalDateTime completedAt) {}
