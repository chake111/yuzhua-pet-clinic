package com.yuzhua.controller;

import com.yuzhua.security.PublicEndpoint;
import com.yuzhua.service.PaymentService;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.ResponseBody;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.ArrayList;
import com.yuzhua.dto.PaymentField;

@Controller
@RequiredArgsConstructor
public class PaymentCallbackController {
    private static final int MAX_BYTES = 65536;
    private final PaymentService payments;

    @Operation(operationId = "paymentCallback", summary = "渠道异步通知，按渠道验签并核对订单金额")
    @PublicEndpoint(allowMutation = true)
    @PostMapping(value = "/payment/callback/{channel}", produces = MediaType.TEXT_PLAIN_VALUE)
    @ResponseBody
    public String callback(@PathVariable String channel, HttpServletRequest request) throws IOException {
        if ("alipay".equals(channel)) {
            List<PaymentField> fields = new ArrayList<>();
            request.getParameterMap().forEach((key, values) -> {
                for (String value : values) {
                    fields.add(new PaymentField(key, value));
                }
            });
            payments.callback(channel, "", "", fields);
        } else {
            byte[] body = request.getInputStream().readNBytes(MAX_BYTES + 1);
            if (body.length > MAX_BYTES) {
                return "failure";
            }
            payments.callback(channel, new String(body, StandardCharsets.UTF_8), request.getHeader("X-Signature"), List.of());
        }
        return "success";
    }
}
