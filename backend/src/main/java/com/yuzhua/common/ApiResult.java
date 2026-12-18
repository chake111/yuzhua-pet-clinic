package com.yuzhua.common;

public sealed interface ApiResult permits Result, OptionalResult, EmptyResult {

    int code();

    String msg();
}
