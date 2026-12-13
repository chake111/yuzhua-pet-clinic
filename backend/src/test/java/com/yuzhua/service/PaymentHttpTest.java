package com.yuzhua.service;

import com.sun.net.httpserver.HttpServer;
import com.yuzhua.common.BizException;
import com.yuzhua.vo.PaymentVo;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.HexFormat;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertThrows;

class PaymentHttpTest {
    private static final String KEY = "local-only-signature-key-20261212";
    private static final String PATH = "/pay-mock/checkout/" + "a".repeat(48);
    private static final String PAID = """
            {"payNo":"P1","tradeNo":"T1","amount":"80.00","status":"PAID","paidAt":"2026-12-12T01:20:44Z"}
            """;
    private static final LocalDateTime END = LocalDateTime.parse("2026-12-12T09:20:45");
    private final AtomicInteger hits = new AtomicInteger();
    private final AtomicReference<String> response = new AtomicReference<>(PAID);
    private HttpServer server;
    private MockPayGateway gateway;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/private", exchange -> {
            try (exchange) {
                String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
                if (!signature(body).equals(exchange.getRequestHeaders().getFirst("X-Signature"))) {
                    exchange.sendResponseHeaders(403, -1);
                    return;
                }
                hits.incrementAndGet();
                String text = response.get();
                if (body.contains("\"op\":\"refund\"") && text.equals(PAID)) {
                    text = refunded();
                }
                byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders("offline".equals(text) ? 503 : 200, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        server.start();
        gateway = new MockPayGateway("http://127.0.0.1:" + server.getAddress().getPort(), KEY);
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    @Test
    void checkoutAndRefundRequireOriginalPaymentNumber() {
        var order = payment("PENDING", null, null);
        response.set("{\"payNo\":\"P1\",\"checkoutUrl\":\"" + PATH + "\"}");
        assertEquals(PATH, gateway.create(order));
        response.set(PAID);
        assertEquals("T1", java.util.Objects.requireNonNull(gateway.query(order)).tradeNo());
        assertTrue(gateway.refund(order, "RP1"));
        assertEquals(4, hits.get());
        response.set(refunded());
        assertTrue(gateway.refund(order, "RP1"));
        assertEquals(5, hits.get());
        response.set("{\"payNo\":\"P2\",\"status\":\"CLOSED\"}");
        assertThrows(BizException.class, () -> gateway.query(order));
        response.set("offline");
        assertThrows(BizException.class, () -> gateway.query(order));
    }

    private static String refunded() {
        return "{\"payNo\":\"P1\",\"status\":\"REFUNDED\",\"refundNo\":\"RP1\",\"amount\":\"80.00\"}";
    }

    private static String signature(String body) {
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(KEY.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.GeneralSecurityException ex) {
            throw new AssertionError(ex);
        }
    }

    private static PaymentVo payment(String status, String url, String refund) {
        return new PaymentVo("P1", 901L, "MOCK", status, new BigDecimal("80.00"), url, END, refund);
    }
}
