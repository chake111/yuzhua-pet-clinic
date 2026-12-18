package com.yuzhua.common;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class TraceIdFilterTest {

    private final TraceIdFilter filter = new TraceIdFilter();

    @AfterEach
    void clearMdc() {
        MDC.clear();
    }

    @Test
    void keepsWellFormedInboundHeader() {
        assertEquals("7f3c1d2e9a4b4c8d8e2f1a2b3c4d5e6f",
                TraceIdFilter.resolve("7f3c1d2e9a4b4c8d8e2f1a2b3c4d5e6f"));
    }

    @Test
    void onlyKeepsSelfShapedInboundHeader() {
        String ours = "9d47a390ecb540fba0328bacf05658a0";
        assertEquals(ours, TraceIdFilter.resolve(ours), "自己生成的 32 位 hex 应原样沿用");

        for (String bad : new String[]{
                null, "", "short", "with space", "abc\nDEFGHIJ", "a".repeat(65), "../etc/passwd",
                "AAAAAAAA",
                "gateway-abc-12345",
                "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
                "9D47A390ECB540FBA0328BACF05658A0",
                "1234567890"}) {
            String id = TraceIdFilter.resolve(bad);
            assertNotEquals(bad, id, "不应沿用：" + (bad == null ? "null" : bad));
            assertTrue(id.matches("[0-9a-f]{32}"), "新号应为 32 位小写 hex：" + id);
        }
    }

    @Test
    void preservesInboundHeaderThroughFilter() throws Exception {
        String inbound = "9d47a390ecb540fba0328bacf05658a0";
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/admin/user/abc");
        request.addHeader(TraceIdFilter.HEADER, inbound);
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicReference<String> insideRequest = new AtomicReference<>();
        FilterChain chain = (req, res) -> insideRequest.set(MDC.get(TraceIdFilter.MDC_KEY));

        filter.doFilter(request, response, chain);

        assertEquals(inbound, response.getHeader(TraceIdFilter.HEADER));
        assertEquals(inbound, insideRequest.get());
    }

    @Test
    void writesHeaderAndClearsMdcAfterRequest() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/admin/user/abc");
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicReference<String> insideRequest = new AtomicReference<>();
        FilterChain chain = (req, res) -> insideRequest.set(MDC.get(TraceIdFilter.MDC_KEY));

        filter.doFilter(request, response, chain);

        String written = response.getHeader(TraceIdFilter.HEADER);
        assertNotNull(written, "响应头必须带追踪号");
        assertEquals(written, insideRequest.get(), "请求线程内的 MDC 与响应头应是同一个号");
        assertNull(MDC.get(TraceIdFilter.MDC_KEY), "请求结束后必须清掉 MDC，否则线程复用会串号");
    }

    @Test
    void clearsMdcEvenWhenChainThrows() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/admin/user/abc");
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain boom = (req, res) -> {
            throw new IllegalStateException("boom");
        };

        try {
            filter.doFilter(request, response, boom);
        } catch (Exception expected) {
            assertEquals("boom", expected.getMessage());
        }
        assertNotNull(response.getHeader(TraceIdFilter.HEADER));
        assertNull(MDC.get(TraceIdFilter.MDC_KEY));
    }

    @Test
    void nestedWorkRestoresTheCallerTraceAfterAnException() {
        TraceIdFilter.runWithTraceId(() -> {
            String outer = TraceIdFilter.current();
            assertNotNull(outer);
            assertTrue(outer.matches("[0-9a-f]{32}"));
            assertThrows(IllegalStateException.class, () -> TraceIdFilter.runWithTraceId(() -> {
                String nested = TraceIdFilter.current();
                assertNotNull(nested);
                assertNotEquals(outer, nested);
                throw new IllegalStateException("controlled failure");
            }));
            assertEquals(outer, TraceIdFilter.current());
        });
        assertNull(TraceIdFilter.current());
        var context = MDC.getCopyOfContextMap();
        assertFalse(context != null && context.containsKey(TraceIdFilter.MDC_KEY));
    }
}
