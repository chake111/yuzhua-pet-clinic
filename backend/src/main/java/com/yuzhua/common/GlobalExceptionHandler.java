package com.yuzhua.common;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.BindException;
import org.springframework.validation.FieldError;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.servlet.NoHandlerFoundException;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import tools.jackson.databind.exc.InvalidFormatException;
import tools.jackson.databind.exc.ValueInstantiationException;

import java.util.stream.Collectors;

@Slf4j
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final int LAST_SERVER_ERROR_STATUS = 599;

    @ExceptionHandler(BizException.class)
    public EmptyResult handleBiz(BizException e, HttpServletResponse response) {
        String msg = e.getMessage() == null ? "操作失败" : e.getMessage();
        log.warn("业务异常: {}", msg);
        if (e.getCode() >= HttpServletResponse.SC_INTERNAL_SERVER_ERROR && e.getCode() <= LAST_SERVER_ERROR_STATUS) {
            response.setStatus(e.getCode());
        }
        return EmptyResult.fail(e.getCode(), msg);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public EmptyResult handleValid(MethodArgumentNotValidException e) {
        String msg = e.getBindingResult().getFieldErrors().stream()
                .map(FieldError::getDefaultMessage)
                .collect(Collectors.joining("；"));
        return EmptyResult.fail(400, msg.isEmpty() ? "参数校验失败" : msg);
    }

    @ExceptionHandler(BindException.class)
    public EmptyResult handleBind(BindException e) {
        String msg = e.getFieldErrors().stream()
                .map(FieldError::getDefaultMessage)
                .collect(Collectors.joining("；"));
        return EmptyResult.fail(400, msg.isEmpty() ? "参数校验失败" : msg);
    }

    @ExceptionHandler(MissingServletRequestParameterException.class)
    public EmptyResult handleMissingParam(MissingServletRequestParameterException e) {
        log.warn("缺少请求参数: {}", e.getParameterName());
        return EmptyResult.fail(400, "操作未成功，请刷新后重试");
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public EmptyResult handleUnreadable(HttpMessageNotReadableException e) {
        log.warn("请求体解析失败: {}", e.getMessage());
        return EmptyResult.fail(400, "提交的内容有误，请刷新后重试");
    }

    @ExceptionHandler({
            MethodArgumentTypeMismatchException.class,
            InvalidFormatException.class,
            ValueInstantiationException.class
    })
    public EmptyResult handleTypeMismatch(Exception e) {
        log.warn("参数格式或枚举编码无效: {}", e.getMessage());
        return EmptyResult.fail(400, "提交的内容有误，请刷新后重试");
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public EmptyResult handleUpload(MaxUploadSizeExceededException e) {
        return EmptyResult.fail(400, "上传文件过大");
    }

    @ExceptionHandler({NoResourceFoundException.class, NoHandlerFoundException.class})
    public EmptyResult handleNotFound(HttpServletRequest request, Exception e) {
        log.warn("接口不存在 uri={}", request.getRequestURI());
        return EmptyResult.fail(404, "请求的地址不存在或已失效");
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public EmptyResult handleMethod(HttpServletRequest request, HttpRequestMethodNotSupportedException e) {
        log.warn("请求方式错误 method={} uri={}", e.getMethod(), request.getRequestURI());
        return EmptyResult.fail(405, "操作未成功，请刷新后重试");
    }

    @ExceptionHandler(DuplicateKeyException.class)
    public EmptyResult handleDuplicateKey(HttpServletRequest request, DuplicateKeyException e) {
        log.warn("唯一键冲突 uri={}", request.getRequestURI());
        return EmptyResult.fail(400, "数据已存在，请刷新后重试");
    }

    @ExceptionHandler(Exception.class)
    public EmptyResult handleOther(HttpServletRequest request, HttpServletResponse response, Exception e) {
        response.setStatus(HttpServletResponse.SC_INTERNAL_SERVER_ERROR);
        String traceId = TraceIdFilter.current();
        log.error("系统异常 traceId={} method={} uri={}", traceId, request.getMethod(),
                request.getRequestURI(), e);
        String msg = traceId == null ? "服务器繁忙，请稍后再试"
                : "服务器繁忙，请稍后再试（追踪号 " + traceId + "）";
        return EmptyResult.fail(500, msg);
    }
}
