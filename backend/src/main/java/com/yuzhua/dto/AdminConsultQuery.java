package com.yuzhua.dto;

import com.yuzhua.domain.enums.ConsultModerationStatus;
import lombok.Data;
import lombok.EqualsAndHashCode;
import org.jspecify.annotations.Nullable;
import org.springdoc.core.annotations.ParameterObject;

@Data
@EqualsAndHashCode(callSuper = true)
@ParameterObject
public class AdminConsultQuery extends ClientConsultQuery {

    private @Nullable ConsultModerationStatus moderateStatus;
}
