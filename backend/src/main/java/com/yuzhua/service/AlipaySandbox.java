package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.dto.PaymentField;
import com.yuzhua.vo.PaymentVo;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

import java.math.BigDecimal;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Base64;
import java.util.Map;
import java.util.List;
import java.util.Objects;
import java.util.TreeMap;
import java.util.stream.Collectors;

import static com.yuzhua.service.GatewayHttp.required;

@Component
public class AlipaySandbox implements PaymentGateway {
    private static final String URL = "https://openapi-sandbox.dl.alipaydev.com/gateway.do";
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final String TRADE = "out_trade_no";
    private final String appId;
    private final String sellerId;
    private final String privateKey;
    private final String publicKey;
    private final String notifyUrl;

    public AlipaySandbox(@Value("${ALIPAY_APP_ID:}") String appId,
                         @Value("${ALIPAY_SELLER_ID:}") String sellerId,
                         @Value("${ALIPAY_PRIVATE_KEY:}") String privateKey,
                         @Value("${ALIPAY_PUBLIC_KEY:}") String publicKey,
                         @Value("${ALIPAY_NOTIFY_URL:}") String notifyUrl) {
        this.appId = appId;
        this.sellerId = sellerId;
        this.privateKey = privateKey;
        this.publicKey = publicKey;
        this.notifyUrl = notifyUrl;
    }

    @Override
    public String channel() {
        return "ALIPAY";
    }

    @Override
    public boolean enabled() {
        return !appId.isBlank() && !sellerId.isBlank() && !privateKey.isBlank() && !publicKey.isBlank()
                && notifyUrl.startsWith("https://") && notifyUrl.endsWith("/payment/callback/alipay");
    }

    @Override
    public String create(PaymentVo order) {
        var result = call("alipay.trade.precreate", Map.of(TRADE, order.payNo(), "subject", "门诊预约",
                "total_amount", order.amount().toPlainString(), "time_expire", DATE.format(order.expiresAt()),
                "seller_id", sellerId));
        requireOrder(result, order);
        return required(result, "qr_code");
    }

    @Override
    public @Nullable Receipt query(PaymentVo order) {
        var result = call("alipay.trade.query", Map.of(TRADE, order.payNo()));
        if ("ACQ.TRADE_NOT_EXIST".equals(result.path("sub_code").asString(""))) {
            return null;
        }
        requireOrder(result, order);
        String state = required(result, "trade_status");
        if ("TRADE_CLOSED".equals(state) || "WAIT_BUYER_PAY".equals(state)) {
            return null;
        }
        if (!paid(state)) {
            throw GatewayHttp.unknown();
        }
        return new Receipt(order.payNo(), new BigDecimal(required(result, "total_amount")),
                required(result, "trade_no"), LocalDateTime.parse(required(result, "send_pay_date"), DATE));
    }

    @Override
    public Receipt verify(String body, @Nullable String signature, List<PaymentField> params) {
        Map<String, String> fields = new TreeMap<>();
        params.forEach(field -> {
            if (!field.value().isEmpty() && fields.putIfAbsent(field.name(), field.value()) != null) {
                throw invalid();
            }
        });
        String sign = fields.remove("sign");
        if (!"RSA2".equals(fields.remove("sign_type")) || !appId.equals(fields.get("app_id"))
                || !sellerId.equals(fields.get("seller_id")) || !paid(fields.get("trade_status"))) {
            throw invalid();
        }
        check(join(fields, false), sign);
        return new Receipt(Objects.requireNonNull(fields.get(TRADE)), new BigDecimal(Objects.requireNonNull(fields.get("total_amount"))),
                Objects.requireNonNull(fields.get("trade_no")), LocalDateTime.parse(Objects.requireNonNull(fields.get("gmt_payment")), DATE));
    }

    @Override
    public boolean refund(PaymentVo order, String refundNo) {
        var current = call("alipay.trade.fastpay.refund.query", Map.of(TRADE, order.payNo(), "out_request_no", refundNo));
        if ("10000".equals(required(current, "code")) && "REFUND_SUCCESS".equals(current.path("refund_status").asString(""))) {
            requireOrder(current, order);
            return refundNo.equals(required(current, "out_request_no"))
                    && order.amount().compareTo(new BigDecimal(required(current, "refund_amount"))) == 0;
        }
        var result = call("alipay.trade.refund", Map.of(TRADE, order.payNo(), "refund_amount", order.amount().toPlainString(),
                "out_request_no", refundNo, "refund_reason", "预约单原路退款"));
        requireOrder(result, order);
        return order.amount().compareTo(new BigDecimal(required(result, "refund_fee"))) == 0
                && "Y".equals(required(result, "fund_change"));
    }

    private void requireOrder(JsonNode result, PaymentVo order) {
        if (!"10000".equals(required(result, "code")) || !order.payNo().equals(required(result, TRADE))) {
            throw GatewayHttp.unknown();
        }
    }

    private JsonNode call(String method, Map<String, String> business) {
        Map<String, String> fields = new TreeMap<>(Map.of("app_id", appId, "method", method, "format", "JSON",
                "charset", "utf-8", "sign_type", "RSA2", "version", "1.0", "timestamp", DATE.format(LocalDateTime.now(ZONE)),
                "biz_content", GatewayHttp.JSON.writeValueAsString(business)));
        if ("alipay.trade.precreate".equals(method)) {
            fields.put("notify_url", notifyUrl);
        }
        fields.put("sign", sign(join(fields, false)));
        String raw = GatewayHttp.send(GatewayHttp.post(URL, join(fields, true))
                .header("Content-Type", "application/x-www-form-urlencoded;charset=utf-8"));
        String name = method.replace('.', '_') + "_response";
        var envelope = GatewayHttp.JSON.readTree(raw);
        int first = raw.indexOf('{', raw.indexOf('"' + name + '"') + name.length() + 2);
        int last = raw.lastIndexOf('}', raw.lastIndexOf("\"sign\""));
        if (first < 0 || last <= first) {
            throw invalid();
        }
        String payload = raw.substring(first, last + 1);
        check(payload, required(envelope, "sign"));
        return GatewayHttp.JSON.readTree(payload);
    }

    private static boolean paid(@Nullable String state) {
        return "TRADE_SUCCESS".equals(state) || "TRADE_FINISHED".equals(state);
    }

    private static String join(Map<String, String> map, boolean encode) {
        return map.entrySet().stream().map(e -> e.getKey() + "=" + (encode
                ? URLEncoder.encode(e.getValue(), StandardCharsets.UTF_8) : e.getValue())).collect(Collectors.joining("&"));
    }

    private String sign(String content) {
        try {
            var signer = Signature.getInstance("SHA256withRSA");
            signer.initSign(KeyFactory.getInstance("RSA").generatePrivate(
                    new PKCS8EncodedKeySpec(Base64.getMimeDecoder().decode(privateKey))));
            signer.update(content.getBytes(StandardCharsets.UTF_8));
            return Base64.getEncoder().encodeToString(signer.sign());
        } catch (GeneralSecurityException | IllegalArgumentException ex) {
            throw invalid();
        }
    }

    private void check(String content, @Nullable String signature) {
        try {
            var verifier = Signature.getInstance("SHA256withRSA");
            verifier.initVerify(KeyFactory.getInstance("RSA").generatePublic(
                    new X509EncodedKeySpec(Base64.getMimeDecoder().decode(publicKey))));
            verifier.update(content.getBytes(StandardCharsets.UTF_8));
            if (signature == null || !verifier.verify(Base64.getDecoder().decode(signature))) {
                throw invalid();
            }
        } catch (GeneralSecurityException | IllegalArgumentException ex) {
            throw invalid();
        }
    }

    private static BizException invalid() {
        return BizException.forbidden("支付宝沙箱签名或交易主体无效");
    }
}
