package com.yuzhua.service;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class CheckoutChannelTest {
    private final PaymentGateway mockGateway = new MockPayGateway("http://localhost", "x".repeat(32));
    private final PaymentGateway incomplete = new AlipaySandbox("", "", "", "", "");

    @Test
    void unavailableSandboxFallsBackToMockAndMissingGatewaysBlockCheckout() {
        var gateways = List.of(mockGateway, incomplete);
        assertEquals("MOCK", new CheckoutChannel(gateways, "AUTO").forOrder(true));
        assertEquals("MOCK", new CheckoutChannel(gateways, "ALIPAY").forOrder(true));
        assertEquals("UNAVAILABLE", new CheckoutChannel(List.of(incomplete), "AUTO").forOrder(true));
        assertNull(new CheckoutChannel(gateways, "AUTO").forOrder(false));
        assertThrows(IllegalArgumentException.class, () -> new CheckoutChannel(gateways, "unknown"));
    }

    @Test
    void onlyConfiguredGatewaysCanBeRecommended() {
        var sandbox = mock(PaymentGateway.class);
        when(sandbox.channel()).thenReturn("ALIPAY");
        when(sandbox.enabled()).thenReturn(true);
        assertEquals("ALIPAY", new CheckoutChannel(List.of(mockGateway, sandbox), "auto").forOrder(true));
        assertEquals("MOCK", new CheckoutChannel(List.of(sandbox, mockGateway), "mock").forOrder(true));
        assertEquals("UNAVAILABLE", new CheckoutChannel(List.of(sandbox), "MOCK").forOrder(true));
    }
}
