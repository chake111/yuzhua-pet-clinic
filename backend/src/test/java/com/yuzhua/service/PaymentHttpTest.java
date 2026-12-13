package com.yuzhua.service;

import com.sun.net.httpserver.HttpServer;
import com.yuzhua.common.BizException;
import com.yuzhua.controller.PaymentCallbackController;
import com.yuzhua.controller.client.PaymentController;
import com.yuzhua.dto.PaymentField;
import com.yuzhua.dto.PaymentForm;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.vo.PaymentVo;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.util.ReflectionTestUtils;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.HexFormat;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PaymentHttpTest {
    private static final String KEY = "local-only-signature-key-20261212";
    private static final String PATH = "/pay-mock/checkout/" + "a".repeat(48);
    private static final String PAID = """
            {"payNo":"P1","tradeNo":"T1","amount":"80.00","status":"PAID","paidAt":"2026-12-12T01:20:44Z"}
            """;
    private static final LocalDateTime END = LocalDateTime.parse("2026-12-12T09:20:45");
    private final PaymentStore store = mock(PaymentStore.class);
    private final AppointmentService appointments = mock(AppointmentService.class);
    private final AppointmentLedger ledger = mock(AppointmentLedger.class);
    private final AtomicInteger hits = new AtomicInteger();
    private final AtomicReference<String> response = new AtomicReference<>(PAID);
    private HttpServer server;
    private MockPayGateway gateway;
    private PaymentService payments;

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
        payments = new PaymentService(store, appointments, ledger, List.of(gateway),
                new CheckoutChannel(List.of(gateway), "AUTO"));
        ReflectionTestUtils.setField(payments, "enabled", true);
        when(ledger.now()).thenReturn(END);
    }

    @Test
    void rejectsStaleOrOverriddenChannelBeforeReservingFunds() {
        var sandbox = mock(PaymentGateway.class);
        when(sandbox.enabled()).thenReturn(true);
        when(sandbox.channel()).thenReturn("ALIPAY");
        List<PaymentGateway> both = List.of(gateway, sandbox);
        var service = new PaymentService(store, appointments, ledger, both, new CheckoutChannel(both, "AUTO"));
        ReflectionTestUtils.setField(service, "enabled", true);
        var failure = assertThrows(BizException.class, () -> service.create(new PaymentForm(901L, "MOCK")));
        assertEquals("收银台渠道已更新，请刷新预约后重试", failure.getMessage());
        verify(store, never()).reserve(any());
    }

    @AfterEach
    void stop() {
        ClinicContext.clear();
        server.stop(0);
    }

    @Test
    void createResumeThenConfirmAndHandleSignedCallbackInOriginalScope() throws Exception {
        var form = new PaymentForm(901L, "MOCK");
        var order = payment("PENDING", null, null);
        var issued = payment("PENDING", PATH, null);
        when(store.reserve(form)).thenReturn(order, issued);
        when(store.checkout(order, PATH)).thenReturn(issued);
        when(store.mine("P1")).thenReturn(issued);
        response.set("{\"payNo\":\"P1\",\"checkoutUrl\":\"" + PATH + "\"}");
        var client = new PaymentController(payments);
        assertEquals(issued, client.create(form).data());
        assertEquals(issued, client.create(form).data());
        assertEquals(issued, client.query("P1").data());
        assertEquals(1, hits.get());

        when(store.scopeForVerifiedTrade("P1", "MOCK")).thenReturn(42L);
        when(store.read("P1")).thenReturn(issued);
        var callback = new PaymentCallbackController(payments);
        var request = new MockHttpServletRequest();
        request.setContent(PAID.getBytes(StandardCharsets.UTF_8));
        request.addHeader("X-Signature", signature(PAID));
        ClinicContext.set(8L, 3L);
        doAnswer(inv -> {
            assertEquals(42L, ClinicContext.workspaceId());
            assertNull(ClinicContext.clinicId());
            return null;
        }).when(store).settle(eq(issued), any());
        assertEquals("success", callback.callback("mock", request));
        assertEquals(8L, ClinicContext.workspaceId());
        assertEquals(3L, ClinicContext.clinicId());
        verify(store).settle(eq(issued), any());
        var large = new MockHttpServletRequest();
        large.setContent(new byte[65537]);
        assertEquals("failure", callback.callback("mock", large));
    }

    @Test
    void verifiedEventsAndQueryFailuresHaveDifferentEffects() {
        var order = payment("PENDING", PATH, null);
        when(store.read("P1")).thenReturn(order);
        payments.reconcile("P1");
        verify(store).settle(eq(order), any());
        verify(appointments).expireOne(901L);
        response.set("{\"payNo\":\"P1\",\"status\":\"CLOSED\"}");
        payments.reconcile("P1");
        verify(store).checked(order, true);
        response.set("offline");
        payments.reconcile("P1");
        verify(store).checked(order, false);
        verify(appointments, times(2)).expireOne(901L);
        when(store.read("P1")).thenReturn(payment("PAID", PATH, null));
        payments.reconcile("P1");
        assertEquals(3, hits.get());
    }

    @Test
    void refundQueriesOriginalIdBeforeSendingAndRetriesOnlyIfUnknown() {
        var order = payment("RETURNING", PATH, "PENDING");
        when(store.read("P1")).thenReturn(order);
        payments.refund("RP1");
        assertEquals(2, hits.get());
        verify(store).refunded(order, "RP1");
        response.set(refunded());
        payments.refund("RP1");
        assertEquals(3, hits.get());
        response.set("offline");
        payments.refund("RP1");
        verify(store).deferRefund(order, "RP1");
        when(store.read("P1")).thenReturn(payment("REFUNDED", PATH, "REFUNDED"));
        payments.refund("RP1");
        assertEquals(4, hits.get());
    }

    @Test
    void invalidChannelAndChangedCheckoutOrMerchantCannotAuthorizePayment() throws Exception {
        var request = new MockHttpServletRequest();
        request.addParameter("app_id", "invalid");
        var callback = new PaymentCallbackController(payments);
        assertThrows(BizException.class, () -> callback.callback("alipay", request));
        assertThrows(BizException.class, () -> payments.callback("mock", PAID, "wrong", List.<PaymentField>of()));
        verify(store, never()).settle(any(), any());
        var order = payment("PENDING", null, null);
        response.set("{\"payNo\":\"P1\",\"checkoutUrl\":\"https://example.invalid/pay\"}");
        assertThrows(BizException.class, () -> gateway.create(order));
        response.set("{\"payNo\":\"P2\",\"status\":\"CLOSED\"}");
        assertThrows(BizException.class, () -> gateway.query(order));
        ReflectionTestUtils.setField(payments, "enabled", false);
        assertThrows(BizException.class, () -> payments.create(new PaymentForm(901L, "MOCK")));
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
