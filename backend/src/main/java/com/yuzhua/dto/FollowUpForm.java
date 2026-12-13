package com.yuzhua.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record FollowUpForm(@NotBlank @Size(max = 200) String note, boolean cancel) {}
