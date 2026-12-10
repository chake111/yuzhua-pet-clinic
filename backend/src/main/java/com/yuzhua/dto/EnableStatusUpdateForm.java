package com.yuzhua.dto;

import com.yuzhua.domain.enums.EnableStatus;
import jakarta.validation.constraints.NotNull;

public record EnableStatusUpdateForm(@NotNull EnableStatus status) {
}
