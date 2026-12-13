package com.yuzhua.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

public record PaymentForm(@NotNull Long appointmentId, @NotNull @Pattern(regexp = "MOCK|ALIPAY") String channel) {}
