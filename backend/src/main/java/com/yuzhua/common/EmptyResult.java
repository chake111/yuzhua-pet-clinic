package com.yuzhua.common;

import java.util.Objects;

public record EmptyResult(int code, String msg) implements ApiResult {

    public EmptyResult {
        Objects.requireNonNull(msg);
    }

    public static EmptyResult ok() {
        return new EmptyResult(200, "操作成功");
    }

    public static EmptyResult ok(String msg) {
        return new EmptyResult(200, msg);
    }

    public static EmptyResult fail(int code, String msg) {
        return new EmptyResult(code, msg);
    }

    public static EmptyResult unauthorized(String msg) {
        return new EmptyResult(401, msg);
    }

    public static EmptyResult forbidden(String msg) {
        return new EmptyResult(403, msg);
    }
}
