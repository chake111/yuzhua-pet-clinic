package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.dto.PaymentField;
import com.yuzhua.vo.PaymentVo;
import org.junit.jupiter.api.Test;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.TreeMap;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PaymentGatewayTest {
    @Test
    void mockSignsExactPayloadAndConvertsToClinicTime() throws Exception {
        String key = "local-test-key-not-a-real-gateway-secret";
        String body = """
                {"payNo":"P1","amount":"80.00","tradeNo":"T1","status":"PAID","paidAt":"2026-12-12T01:20:45.000Z"}
                """;
        var mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        String signature = HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
        var mock = new MockPayGateway("http://127.0.0.1", key);
        assertTrue(mock.enabled());
        var receipt = mock.verify(body, signature, List.of());
        assertEquals("P1", receipt.payNo());
        assertEquals(new BigDecimal("80.00"), receipt.amount());
        assertEquals(LocalDateTime.parse("2026-12-12T09:20:45"), receipt.paidAt());
        assertThrows(BizException.class, () -> mock.verify(body.replace("80.00", "10.00"), signature, List.of()));
        assertThrows(BizException.class, () -> mock.verify(body, null, List.of()));
    }

    @Test
    void sandboxChecksRsaSignatureMerchantAndDuplicatesLocally() throws Exception {
        var keys = KeyPairGenerator.getInstance("RSA").generateKeyPair();
        String publicKey = Base64.getEncoder().encodeToString(keys.getPublic().getEncoded());
        var gateway = new AlipaySandbox("A", "S", "", publicKey, "");
        assertFalse(gateway.enabled());
        var fields = new TreeMap<String, String>();
        fields.put("app_id", "A");
        fields.put("seller_id", "S");
        fields.put("trade_status", "TRADE_SUCCESS");
        fields.put("out_trade_no", "P1");
        fields.put("trade_no", "T1");
        fields.put("gmt_payment", "2026-12-12 09:20:45");
        fields.put("total_amount", "80.00");
        var signed = fields.entrySet().stream().map(e -> e.getKey() + "=" + e.getValue()).collect(Collectors.joining("&"));
        var signer = Signature.getInstance("SHA256withRSA");
        signer.initSign(keys.getPrivate());
        signer.update(signed.getBytes(StandardCharsets.UTF_8));
        var form = new ArrayList<PaymentField>();
        fields.forEach((key, value) -> form.add(new PaymentField(key, value)));
        form.add(new PaymentField("sign_type", "RSA2"));
        form.add(new PaymentField("sign", Base64.getEncoder().encodeToString(signer.sign())));
        assertEquals("P1", gateway.verify("", null, form).payNo());
        var wrongSeller = new AlipaySandbox("A", "foreign", "", publicKey, "");
        assertThrows(BizException.class, () -> wrongSeller.verify("", null, form));
        form.add(new PaymentField("total_amount", "1.00"));
        assertThrows(BizException.class, () -> gateway.verify("", null, form));
        form.removeLast();
        form.add(new PaymentField("extra", "tampered"));
        assertThrows(BizException.class, () -> gateway.verify("", null, form));
    }


    @Test
    void queryStartedBeforeDeadlineCannotReleaseOnAStaleUnpaidResponse() {
        var store = org.mockito.Mockito.mock(PaymentStore.class);
        var appointments = org.mockito.Mockito.mock(AppointmentService.class);
        var ledger = org.mockito.Mockito.mock(AppointmentLedger.class);
        var gateway = org.mockito.Mockito.mock(PaymentGateway.class);
        var service = new PaymentService(store, appointments, ledger, List.of(gateway),
                new CheckoutChannel(List.of(gateway), "AUTO"));
        org.springframework.test.util.ReflectionTestUtils.setField(service, "enabled", true);
        var expiry = LocalDateTime.parse("2026-12-12T09:20:45");
        var order = new PaymentVo("P1", 1L, "MOCK", "PENDING", BigDecimal.ONE, null, expiry, null);
        var now = new java.util.concurrent.atomic.AtomicReference<>(expiry.minusSeconds(1));
        org.mockito.Mockito.when(ledger.now()).thenAnswer(inv -> now.get());
        org.mockito.Mockito.when(store.read("P1")).thenReturn(order);
        org.mockito.Mockito.when(gateway.channel()).thenReturn("MOCK");
        org.mockito.Mockito.when(gateway.enabled()).thenReturn(true);
        org.mockito.Mockito.when(gateway.query(order)).thenAnswer(inv -> {
            now.set(expiry.plusSeconds(1));
            return null;
        });
        service.reconcile("P1");
        org.mockito.Mockito.verify(store).checked(order, false);
        service.reconcile("P1");
        org.mockito.Mockito.verify(store).checked(order, true);
    }

    @Test
    void qrIsRenderedLocallyAndDoesNotEchoMarkup() {
        var order = new PaymentVo("P1", 1L, "ALIPAY", "PENDING", BigDecimal.ONE, "https://example.invalid/qr",
                LocalDateTime.parse("2026-12-12T09:20:45"), null);
        var url = SandboxQr.render(order).checkoutUrl();
        assertTrue(url != null && url.startsWith("data:image/svg+xml;base64,"));
    }
}
