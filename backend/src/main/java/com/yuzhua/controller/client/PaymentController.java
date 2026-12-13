package com.yuzhua.controller.client;

import com.yuzhua.common.Result;
import com.yuzhua.dto.PaymentForm;
import com.yuzhua.service.PaymentService;
import com.yuzhua.vo.PaymentVo;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/client/payments")
@RequiredArgsConstructor
public class PaymentController {
    private final PaymentService payments;

    @Operation(operationId = "clientPaymentStart", summary = "创建或恢复本次支付")
    @PostMapping
    public Result<PaymentVo> create(@Valid @RequestBody PaymentForm form) {
        return Result.ok(payments.create(form));
    }

    @Operation(operationId = "clientPaymentQuery", summary = "查询本人支付及原路退款状态")
    @GetMapping("/{payNo}")
    public Result<PaymentVo> query(@PathVariable String payNo) {
        return Result.ok(payments.query(payNo));
    }
}
