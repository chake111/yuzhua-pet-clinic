package com.yuzhua.vo;

import org.jspecify.annotations.Nullable;

public record PetDisplayVo(
        Long id,
        String name,
        String species,
        @Nullable String breed,
        @Nullable String avatar
) {
}
