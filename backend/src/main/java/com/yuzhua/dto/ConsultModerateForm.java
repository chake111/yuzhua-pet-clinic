package com.yuzhua.dto;

import com.yuzhua.domain.enums.ConsultModerationStatus;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.jspecify.annotations.Nullable;

public record ConsultModerateForm(@NotNull ConsultModerationStatus moderateStatus, @Size(max = 255) @Nullable String reason) {
}
