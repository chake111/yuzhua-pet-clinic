package com.yuzhua.common;

import org.jspecify.annotations.Nullable;

import java.util.Objects;

public record OptionalResult<T>(int code, String msg, @Nullable T data) implements ApiResult {

    public OptionalResult {
        Objects.requireNonNull(msg);
    }

    public static <T> OptionalResult<T> of(@Nullable T data) {
        return new OptionalResult<>(200, "操作成功", data);
    }
}
