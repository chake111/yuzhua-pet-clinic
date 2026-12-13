package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.vo.PaymentVo;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.time.LocalDateTime;
import java.util.ArrayDeque;
import java.util.Base64;
import java.util.Deque;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AlipaySandboxTest {
    private final Deque<String> responses = new ArrayDeque<>();
    private final PaymentVo order = new PaymentVo("P1", 901L, "ALIPAY", "PENDING",
            new BigDecimal("80.00"), null, LocalDateTime.parse("2026-12-12T12:00:00"), null);

    @Test
    void signedPrecreateQueryRefundAndReplayUseOnlyInMemoryResponses() throws Exception {
        KeyPair keys = KeyPairGenerator.getInstance("RSA").generateKeyPair();
        var gateway = new AlipaySandbox("A", "S", Base64.getEncoder().encodeToString(keys.getPrivate().getEncoded()),
                Base64.getEncoder().encodeToString(keys.getPublic().getEncoded()),
                "https://example.invalid/payment/callback/alipay");
        assertTrue(gateway.enabled());
        enqueue(keys, "precreate", "\"qr_code\":\"sandbox-qr\"");
        enqueue(keys, "query", "\"trade_status\":\"WAIT_BUYER_PAY\"");
        enqueue(keys, "query", "\"trade_status\":\"TRADE_SUCCESS\",\"trade_no\":\"T1\","
                + "\"total_amount\":\"80.00\",\"send_pay_date\":\"2026-12-12 11:59:59\"");
        enqueue(keys, "fastpay_refund_query", "\"refund_status\":\"PENDING\"");
        enqueue(keys, "refund", "\"refund_fee\":\"80.00\",\"fund_change\":\"Y\"");
        enqueue(keys, "fastpay_refund_query", "\"refund_status\":\"REFUND_SUCCESS\","
                + "\"out_request_no\":\"RP1\",\"refund_amount\":\"80.00\"");
        enqueue(keys, "fastpay_refund_query", "\"refund_status\":\"REFUND_SUCCESS\","
                + "\"out_request_no\":\"RP2\",\"refund_amount\":\"80.00\"");
        responses.add("{\"alipay_trade_query_response\":{\"code\":\"10000\"},\"sign\":\"invalid\"}");
        try (var ignored = Mockito.mockStatic(GatewayHttp.class, invocation -> {
            if ("send".equals(invocation.getMethod().getName())) {
                return responses.removeFirst();
            }
            return invocation.callRealMethod();
        })) {
            assertEquals("sandbox-qr", gateway.create(order));
            assertNull(gateway.query(order));
            var result = gateway.query(order);
            assertEquals("T1", result.tradeNo());
            assertEquals(order.amount(), result.amount());
            assertEquals(order.expiresAt().minusSeconds(1), result.paidAt());
            assertTrue(gateway.refund(order, "RP1"));
            assertTrue(gateway.refund(order, "RP1"));
            assertFalse(gateway.refund(order, "RP1"));
            assertThrows(BizException.class, () -> gateway.query(order));
            assertTrue(responses.isEmpty());
        }
    }

    private void enqueue(KeyPair keys, String name, String fields) throws Exception {
        String content = "{\"code\":\"10000\",\"out_trade_no\":\"P1\"," + fields + "}";
        Signature signer = Signature.getInstance("SHA256withRSA");
        signer.initSign(keys.getPrivate());
        signer.update(content.getBytes(StandardCharsets.UTF_8));
        String signature = Base64.getEncoder().encodeToString(signer.sign());
        responses.add("{\"alipay_trade_" + name + "_response\":" + content + ",\"sign\":\"" + signature + "\"}");
    }
}
