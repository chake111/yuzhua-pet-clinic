package com.yuzhua.dto;

import com.yuzhua.domain.enums.ConsultSessionStatus;
import lombok.Data;
import lombok.EqualsAndHashCode;
import org.jspecify.annotations.Nullable;
import org.springdoc.core.annotations.ParameterObject;

@Data
@EqualsAndHashCode(callSuper = true)
@ParameterObject
public class ClientConsultQuery extends PageQuery {

    private @Nullable ConsultSessionStatus status;

}
