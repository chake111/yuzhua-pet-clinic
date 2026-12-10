package com.yuzhua.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.jspecify.annotations.Nullable;

public record MessageHiddenForm(
        @NotNull @Min(0) @Max(1) Integer hidden,
        @Size(max = 255) @Nullable String reason
) {
}
