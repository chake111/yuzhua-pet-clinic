package com.yuzhua.service;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/** 新订单的收银台入口。旧交易的查询、回调和退款始终沿用原渠道。 */
@Component
public final class CheckoutChannel {
    private final String channel;

    public CheckoutChannel(List<PaymentGateway> gateways,
                           @Value("${yuzhua.payment.channel:AUTO}") String preference) {
        String selected = preference.strip().toUpperCase(Locale.ROOT);
        if (!Set.of("AUTO", "ALIPAY", "MOCK").contains(selected)) {
            throw new IllegalArgumentException("未知收银台渠道");
        }
        Set<String> active = gateways.stream().filter(PaymentGateway::enabled)
                .map(PaymentGateway::channel).collect(Collectors.toSet());
        if (!"MOCK".equals(selected) && active.contains("ALIPAY")) {
            channel = "ALIPAY";
        } else {
            channel = active.contains("MOCK") ? "MOCK" : "UNAVAILABLE";
        }
    }

    public @Nullable String forOrder(boolean enabled) {
        if (com.yuzhua.security.ClinicContext.workspaceId() != 1 && !"MOCK".equals(channel)) {
            return null;
        }
        return enabled ? channel : null;
    }
}
