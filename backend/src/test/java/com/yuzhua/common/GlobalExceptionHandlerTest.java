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
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.validation.BeanPropertyBindingResult;
import org.springframework.validation.FieldError;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.servlet.NoHandlerFoundException;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class GlobalExceptionHandlerTest {

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    @Test
    void serverFailuresUseHttpStatusAndKeepJsonBusinessCode() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(new FailureController()).setControllerAdvice(handler).build();
        mvc.perform(get("/failure")).andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value(500));
        mvc.perform(get("/storage-full")).andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value(503));
        mvc.perform(get("/forbidden")).andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(403));
    }

    @RestController
    static class FailureController {
        @GetMapping("/failure")
        public EmptyResult failure() {
            throw new IllegalStateException("controlled failure");
        }

        @GetMapping("/storage-full")
        public EmptyResult full() {
            throw new BizException(503, "存储空间不足");
        }

        @GetMapping("/forbidden")
        public EmptyResult forbidden() {
            throw new BizException(403, "无权限");
        }
    }

    @AfterEach
    void clearMdc() {
        MDC.remove(TraceIdFilter.MDC_KEY);
    }

    @Test
    void handleBizFallsBackNullMessageToDefaultAndPreservesCode() {
        MockHttpServletResponse response = new MockHttpServletResponse();
        EmptyResult custom = handler.handleBiz(new BizException(403, "无权限"), response);
        assertThat(custom.code()).isEqualTo(403);
        assertThat(custom.msg()).isEqualTo("无权限");

        EmptyResult nullMsg = handler.handleBiz(new BizException(409, null), response);
        assertThat(nullMsg.code()).isEqualTo(409);
        assertThat(nullMsg.msg()).isEqualTo("操作失败");
    }

    @Test
    void onlyBusinessCodesInTheHttpServerErrorRangeSetTheTransportStatus() {
        for (int code : new int[]{499, 500, 599, 600}) {
            MockHttpServletResponse response = new MockHttpServletResponse();
            assertThat(handler.handleBiz(new BizException(code, "test"), response).code()).isEqualTo(code);
            assertThat(response.getStatus()).isEqualTo(code == 499 || code == 600 ? 200 : code);
        }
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
        MockHttpServletResponse response = new MockHttpServletResponse();
        EmptyResult withoutTrace = handler.handleOther(req, response, new IllegalStateException("boom"));
        assertThat(withoutTrace.code()).isEqualTo(500);
        assertThat(withoutTrace.msg()).isEqualTo("服务器繁忙，请稍后再试");

        MDC.put(TraceIdFilter.MDC_KEY, "0123456789abcdef0123456789abcdef");
        EmptyResult withTrace = handler.handleOther(req, response, new IllegalStateException("boom"));
        assertThat(withTrace.code()).isEqualTo(500);
        assertThat(withTrace.msg()).isEqualTo("服务器繁忙，请稍后再试（追踪号 0123456789abcdef0123456789abcdef）");
    }
}
