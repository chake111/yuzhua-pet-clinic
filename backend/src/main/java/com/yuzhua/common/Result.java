package com.yuzhua.common;

import java.util.Objects;

/** 统一非空响应信封：构造函数强制 {@code msg} 与 {@code data} 非空，{@code ok} 工厂默认写入 {@code code=200}。 */
public record Result<T>(int code, String msg, T data) implements ApiResult {

    public Result {
        Objects.requireNonNull(msg);
        Objects.requireNonNull(data);
    }

    public static <T> Result<T> ok(T data) {
        return new Result<>(200, "操作成功", Objects.requireNonNull(data));
    }

    public static <T> Result<T> ok(String msg, T data) {
        return new Result<>(200, msg, Objects.requireNonNull(data));
    }
}
