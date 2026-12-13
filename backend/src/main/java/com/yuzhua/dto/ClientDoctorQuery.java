package com.yuzhua.dto;

import lombok.Data;
import lombok.EqualsAndHashCode;
import org.jspecify.annotations.Nullable;
import org.springdoc.core.annotations.ParameterObject;

@Data
@EqualsAndHashCode(callSuper = true)
@ParameterObject
public class ClientDoctorQuery extends PageQuery {

    private @Nullable Long departmentId;
    private @Nullable Long clinicId;
    private @Nullable Long serviceItemId;
    private java.time.@Nullable LocalDate date;
    private @Nullable Integer period;
    private @Nullable String serviceMode;
    @jakarta.validation.constraints.Size(max = 100)
    private java.util.@Nullable List<Long> clinicOrder;

    private @Nullable String keyword;

    private @Nullable String sort;
    private @Nullable Boolean onlineOnly;
    private @Nullable Boolean hasSlots;

}
