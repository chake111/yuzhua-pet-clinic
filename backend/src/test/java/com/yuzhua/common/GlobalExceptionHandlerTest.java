package com.yuzhua.common;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.core.MethodParameter;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.mock.http.MockHttpInputMessage;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.validation.BeanPropertyBindingResult;
import org.springframework.validation.FieldError;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.servlet.NoHandlerFoundException;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;

class GlobalExceptionHandlerTest {

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    @AfterEach
    void clearMdc() {
        MDC.remove(TraceIdFilter.MDC_KEY);
    }

    @Test
    void handleBizFallsBackNullMessageToDefaultAndPreservesCode() {
        EmptyResult custom = handler.handleBiz(new BizException(403, "无权限"));
        assertThat(custom.code()).isEqualTo(403);
        assertThat(custom.msg()).isEqualTo("无权限");

        EmptyResult nullMsg = handler.handleBiz(new BizException(409, null));
        assertThat(nullMsg.code()).isEqualTo(409);
        assertThat(nullMsg.msg()).isEqualTo("操作失败");
    }

    @Test
    void handleValidAndBindJoinMessagesAndFallbackWhenEmpty() throws NoSuchMethodException {
        MethodParameter param = new MethodParameter(
                GlobalExceptionHandler.class.getDeclaredMethod("handleMissingParam",
                        MissingServletRequestParameterException.class),
                0);

        BeanPropertyBindingResult emptyBind = new BeanPropertyBindingResult(new Object(), "form");
        EmptyResult validEmpty = handler.handleValid(new MethodArgumentNotValidException(param, emptyBind));
        assertThat(validEmpty.code()).isEqualTo(400);
        assertThat(validEmpty.msg()).isEqualTo("参数校验失败");
        EmptyResult bindEmpty = handler.handleBind(new org.springframework.validation.BindException(emptyBind));
        assertThat(bindEmpty.code()).isEqualTo(400);
        assertThat(bindEmpty.msg()).isEqualTo("参数校验失败");

        BeanPropertyBindingResult withErrors = new BeanPropertyBindingResult(new Object(), "form");
        withErrors.addError(new FieldError("form", "name", "名称必填"));
        withErrors.addError(new FieldError("form", "phone", "手机号无效"));
        EmptyResult validJoined = handler.handleValid(new MethodArgumentNotValidException(param, withErrors));
        assertThat(validJoined.msg()).isEqualTo("名称必填；手机号无效");
        EmptyResult bindJoined = handler.handleBind(new org.springframework.validation.BindException(withErrors));
        assertThat(bindJoined.msg()).isEqualTo("名称必填；手机号无效");
    }

    @Test
    void handleRequestBindingUploadNotFoundMethodAndDuplicateKey() {
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/client/appointment");

        assertThat(handler.handleMissingParam(new MissingServletRequestParameterException("id", "Long")).code())
                .isEqualTo(400);
        assertThat(handler.handleUnreadable(new HttpMessageNotReadableException(
                "bad json", new MockHttpInputMessage("{}".getBytes(StandardCharsets.UTF_8)))).code())
                .isEqualTo(400);
        assertThat(handler.handleTypeMismatch(new MethodArgumentTypeMismatchException(
                "x", Long.class, "id", null, new NumberFormatException())).code())
                .isEqualTo(400);
        assertThat(handler.handleUpload(new MaxUploadSizeExceededException(1024L)).msg())
                .isEqualTo("上传文件过大");
        assertThat(handler.handleNotFound(req, new NoHandlerFoundException("GET", "/none", new HttpHeaders())).code())
                .isEqualTo(404);
        assertThat(handler.handleMethod(req, new HttpRequestMethodNotSupportedException(HttpMethod.DELETE.name())).code())
                .isEqualTo(405);
        assertThat(handler.handleDuplicateKey(req, new DuplicateKeyException("uk")).code())
                .isEqualTo(400);
    }

    @Test
    void handleOtherIncludesTraceIdOnlyWhenPresentInMdc() {
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/client/home");

        MDC.remove(TraceIdFilter.MDC_KEY);
        EmptyResult withoutTrace = handler.handleOther(req, new IllegalStateException("boom"));
        assertThat(withoutTrace.code()).isEqualTo(500);
        assertThat(withoutTrace.msg()).isEqualTo("服务器繁忙，请稍后再试");

        MDC.put(TraceIdFilter.MDC_KEY, "0123456789abcdef0123456789abcdef");
        EmptyResult withTrace = handler.handleOther(req, new IllegalStateException("boom"));
        assertThat(withTrace.code()).isEqualTo(500);
        assertThat(withTrace.msg()).isEqualTo("服务器繁忙，请稍后再试（追踪号 0123456789abcdef0123456789abcdef）");
    }
}
