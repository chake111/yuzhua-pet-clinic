package com.yuzhua.vo;

import org.jspecify.annotations.Nullable;

import java.math.BigDecimal;
import java.time.LocalDate;

public record ClinicalPetVo(
        Long id, String name, String species, @Nullable String breed, @Nullable Integer gender,
        @Nullable LocalDate birthday, @Nullable Integer ageMonth, @Nullable BigDecimal weight,
        @Nullable Integer isNeutered, @Nullable Integer vaccineStatus, @Nullable Integer dewormFlag,
        @Nullable String allergy, @Nullable String medicalHistory
) {
}
