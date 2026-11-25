package com.yuzhua.common;

/** 统一响应密封信封：按载体语义收敛为非空 {@link Result}、可空 {@link OptionalResult} 与无载体 {@link EmptyResult}。 */
public sealed interface ApiResult permits Result, OptionalResult, EmptyResult {

    int code();

    String msg();
}
