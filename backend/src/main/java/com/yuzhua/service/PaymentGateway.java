package com.yuzhua.service;

import com.yuzhua.vo.PaymentVo;
import com.yuzhua.dto.PaymentField;
import org.jspecify.annotations.Nullable;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;

public interface PaymentGateway {
    ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    record Receipt(String payNo, BigDecimal amount, String tradeNo, LocalDateTime paidAt) {}

    String channel();
    boolean enabled();
    String create(PaymentVo order);
    @Nullable Receipt query(PaymentVo order);
    Receipt verify(String body, @Nullable String signature, List<PaymentField> params);
    boolean refund(PaymentVo order, String refundNo);
}
