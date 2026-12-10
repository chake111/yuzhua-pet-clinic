package com.yuzhua.dto;

import lombok.Data;
import lombok.EqualsAndHashCode;
import org.jspecify.annotations.Nullable;
import org.springdoc.core.annotations.ParameterObject;

@Data
@EqualsAndHashCode(callSuper = true)
@ParameterObject
public class RecordQuery extends PageQuery {

    private @Nullable Long doctorId;
    private @Nullable Long petId;
    private @Nullable String keyword;
}
