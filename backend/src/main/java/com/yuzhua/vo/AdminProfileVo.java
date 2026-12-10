package com.yuzhua.vo;

import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import org.jspecify.annotations.Nullable;

public record AdminProfileVo(
        Long id,
        String username,
        @Nullable String name,
        @Nullable String avatar,
        TokenType typ,
        @Nullable UserRole role,
        @Nullable Long doctorId,
        @Nullable String doctorName,
        @Nullable String departmentName
) {
}
