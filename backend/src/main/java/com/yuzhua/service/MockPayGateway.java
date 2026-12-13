package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.dto.PaymentField;
import com.yuzhua.vo.PaymentVo;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.HexFormat;
import java.util.Map;
import java.util.List;

import static com.yuzhua.service.GatewayHttp.required;

@Component
public class MockPayGateway implements PaymentGateway {
    private static final int MIN_SECRET = 32;
    private final String url;
    private final String secret;

    public MockPayGateway(@Value("${MOCK_GATEWAY_URL:}") String url, @Value("${MOCK_GATEWAY_SECRET:}") String secret) {
        this.url = url;
        this.secret = secret;
    }

    @Override
    public String channel() {
        return "MOCK";
    }

    @Override
    public boolean enabled() {
        return !url.isBlank() && secret.length() >= MIN_SECRET;
    }

    @Override
    public String create(PaymentVo order) {
        String path = required(call("create", order, ""), "checkoutUrl");
        if (!path.matches("/pay-mock/checkout/[0-9a-f]{48}")) {
            throw GatewayHttp.unknown();
        }
        return path;
    }

    @Override
    public @Nullable Receipt query(PaymentVo order) {
        var node = call("query", order, "");
        return switch (required(node, "status")) {
            case "PAID", "REFUNDED" -> receipt(node);
            case "CLOSED", "MISSING", "PENDING" -> null;
            default -> throw GatewayHttp.unknown();
        };
    }

    @Override
    public Receipt verify(String body, @Nullable String signature, List<PaymentField> params) {
        if (signature == null || !MessageDigest.isEqual(sign(body).getBytes(StandardCharsets.US_ASCII),
                signature.getBytes(StandardCharsets.US_ASCII))) {
            throw BizException.forbidden("支付通知签名无效");
        }
        return receipt(GatewayHttp.JSON.readTree(body));
    }

    @Override
    public boolean refund(PaymentVo order, String refundNo) {
        var query = call("refundQuery", order, refundNo);
        var result = "REFUNDED".equals(required(query, "status")) ? query : call("refund", order, refundNo);
        return "REFUNDED".equals(required(result, "status"))
                && refundNo.equals(required(result, "refundNo"))
                && order.amount().compareTo(new BigDecimal(required(result, "amount"))) == 0;
    }

    private Receipt receipt(JsonNode node) {
        if (!"PAID".equals(required(node, "status")) && !"REFUNDED".equals(required(node, "status"))) {
            throw GatewayHttp.unknown();
        }
        return new Receipt(required(node, "payNo"), new BigDecimal(required(node, "amount")),
                required(node, "tradeNo"), LocalDateTime.ofInstant(Instant.parse(required(node, "paidAt")), ZONE));
    }

    private JsonNode call(String op, PaymentVo order, String refundNo) {
        String body = GatewayHttp.JSON.writeValueAsString(Map.of("op", op, "payNo", order.payNo(),
                "amount", order.amount().toPlainString(), "refundNo", refundNo,
                "expiresAt", order.expiresAt().atZone(ZONE).toInstant().toEpochMilli()));
        String response = GatewayHttp.send(GatewayHttp.post(url + "/private", body)
                .header("Content-Type", "application/json").header("X-Signature", sign(body)));
        var result = GatewayHttp.JSON.readTree(response);
        if (!order.payNo().equals(required(result, "payNo"))) {
            throw GatewayHttp.unknown();
        }
        return result;
    }

    private String sign(String body) {
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
