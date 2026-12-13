package com.yuzhua.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.jspecify.annotations.Nullable;

public record ConsultForm(
        @NotNull(message = "请选择问诊宠物")
        Long petId,
        @NotNull(message = "请选择医生")
        Long doctorId,
        @NotBlank(message = "请描述症状")
        @Size(max = 500, message = "症状描述不超过 500 字")
        String symptom,
        @Nullable String images,
        @Nullable Boolean shareHistory
) {
    public ConsultForm(Long petId, Long doctorId, String symptom, @Nullable String images) {
        this(petId, doctorId, symptom, images, false);
    }
}
