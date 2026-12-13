package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.dto.PaymentField;
import com.yuzhua.dto.PaymentForm;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.vo.PaymentVo;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
@Slf4j
public class PaymentService {
    private final PaymentStore store;
    private final AppointmentService appointments;
    private final AppointmentLedger ledger;
    private final List<PaymentGateway> gateways;
    private final CheckoutChannel checkoutChannel;
    @Value("${yuzhua.payment.enabled:false}")
    private boolean enabled;

    private PaymentGateway gateway(String channel) {
        if (!enabled) {
            throw new BizException("收银台暂未启用");
        }
        return gateways.stream().filter(g -> g.channel().equals(channel) && g.enabled()).findFirst()
                .orElseThrow(() -> new BizException("该渠道暂不可用"));
    }

    public PaymentVo create(PaymentForm form) {
        var gateway = gateway(form.channel());
        if (!form.channel().equals(checkoutChannel.forOrder(enabled))) {
            throw new BizException("收银台渠道已更新，请刷新预约后重试");
        }
        var order = store.reserve(form);
        if (order.checkoutUrl() != null || !"PENDING".equals(order.status())) {
            return SandboxQr.render(order);
        }
        return SandboxQr.render(store.checkout(order, gateway.create(order)));
    }

    public PaymentVo query(String number) {
        return SandboxQr.render(store.mine(number));
    }

    public void callback(String channel, String body, @Nullable String signature, List<PaymentField> params) {
        var gateway = gateway(channel.toUpperCase(Locale.ROOT));
        var receipt = gateway.verify(body, signature, params);
        long scope = store.scopeForVerifiedTrade(receipt.payNo(), gateway.channel());
        long previous = ClinicContext.workspaceId();
        var clinic = ClinicContext.clinicId();
        try {
            ClinicContext.set(scope, null);
            store.settle(store.read(receipt.payNo()), receipt);
        } finally {
            ClinicContext.set(previous, clinic);
        }
    }

    public void reconcile(String payNo) {
        var order = store.read(payNo);
        if (!"PENDING".equals(order.status())) {
            return;
        }
        boolean checkedAfterCutoff = !ledger.now().isBefore(order.expiresAt());
        try {
            var receipt = gateway(order.channel()).query(order);
            if (receipt != null) {
                store.settle(order, receipt);
            } else {
                store.checked(order, checkedAfterCutoff);
            }
        } catch (RuntimeException ex) {
            store.checked(order, false);
            return;
        }
        appointments.expireOne(order.appointmentId());
    }

    public void refund(String refundNo) {
        var order = store.read(refundNo.substring(1));
        if (!"PENDING".equals(order.refundStatus())) {
            return;
        }
        try {
            if (gateway(order.channel()).refund(order, refundNo)) {
                store.refunded(order, refundNo);
                return;
            }
        } catch (RuntimeException ex) {
            log.warn("退款核实失败，按原退款号重试：{} ({})", refundNo, ex.getClass().getSimpleName());
        }
        store.deferRefund(order, refundNo);
    }
}
