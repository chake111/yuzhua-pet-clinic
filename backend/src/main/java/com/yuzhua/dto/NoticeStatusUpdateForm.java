package com.yuzhua.dto;

import com.yuzhua.domain.enums.NoticeStatus;
import jakarta.validation.constraints.NotNull;

public record NoticeStatusUpdateForm(@NotNull NoticeStatus status) {
}
