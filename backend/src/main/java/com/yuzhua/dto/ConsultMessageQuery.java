package com.yuzhua.dto;

import jakarta.validation.constraints.Min;
import lombok.Data;
import lombok.EqualsAndHashCode;
import org.jspecify.annotations.Nullable;
import org.springdoc.core.annotations.ParameterObject;

@Data
@EqualsAndHashCode(callSuper = true)
@ParameterObject
public class ConsultMessageQuery extends PageQuery {
    @Min(value = 1, message = "beforeId 必须为正数")
    private @Nullable Long beforeId;
    @Min(value = 1, message = "afterId 必须为正数")
    private @Nullable Long afterId;
}
