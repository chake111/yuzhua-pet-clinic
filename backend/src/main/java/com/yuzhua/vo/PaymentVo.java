package com.yuzhua.vo;

import org.jspecify.annotations.Nullable;

import java.math.BigDecimal;
import java.time.LocalDateTime;

public record PaymentVo(String payNo, Long appointmentId, String channel, String status, BigDecimal amount,
                        @Nullable String checkoutUrl, LocalDateTime expiresAt, @Nullable String refundStatus) {}
