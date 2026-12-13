package com.yuzhua.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import org.jspecify.annotations.Nullable;

public final class FileUploadDto {
    public static final int MAX_BYTES = 5 * 1024 * 1024;
    private FileUploadDto() {}

    public record Presign(
            @NotBlank @Pattern(regexp = "PET|PROFILE|BOOKING|CONSULT|MESSAGE|REVIEW|DOCTOR|NOTICE|RECORD") String purpose,
            @Positive @Nullable Long clinicId,
            @Min(1) @Max(MAX_BYTES) int size,
            @NotBlank @Pattern(regexp = "image/(jpeg|png|webp|gif)") String contentType,
            @NotBlank @Pattern(regexp = "[0-9a-f]{64}") String sha256) {}

    public record Confirm(
            @NotBlank @Pattern(regexp = "[0-9a-f]{32}") String id,
            @NotBlank @Pattern(regexp = "[a-zA-Z0-9-]{1,120}") String etag) {}
}
