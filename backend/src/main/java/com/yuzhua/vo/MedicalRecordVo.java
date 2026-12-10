package com.yuzhua.vo;

import org.jspecify.annotations.Nullable;

import java.time.LocalDate;
import java.time.LocalDateTime;

public record MedicalRecordVo(
        Long id,
        String recordNo,
        Long appointmentId,
        Long userId,
        Long petId,
        Long doctorId,
        Long departmentId,
        LocalDate visitDate,
        @Nullable String chiefComplaint,
        @Nullable String physicalExam,
        String diagnosis,
        @Nullable String prescription,
        @Nullable String treatment,
        @Nullable String advice,
        @Nullable LocalDate nextVisitDate,
        @Nullable String images,
        @Nullable LocalDateTime createTime,
        @Nullable String petName,
        @Nullable String petSpecies,
        @Nullable String petBreed,
        @Nullable String petAvatar,
        @Nullable String doctorName,
        @Nullable String doctorTitle,
        @Nullable String departmentName
) {
}
