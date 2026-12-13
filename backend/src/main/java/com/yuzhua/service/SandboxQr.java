package com.yuzhua.service;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.WriterException;
import com.google.zxing.qrcode.QRCodeWriter;
import com.yuzhua.vo.PaymentVo;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

final class SandboxQr {
    private SandboxQr() {}

    static PaymentVo render(PaymentVo order) {
        String text = order.checkoutUrl();
        if (text == null || !"ALIPAY".equals(order.channel())) {
            return order;
        }
        try {
            var matrix = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 1, 1);
            int side = matrix.getWidth();
            var svg = new StringBuilder("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ")
                    .append(side).append(' ').append(side)
                    .append("' shape-rendering='crispEdges'><rect width='100%' height='100%' fill='white'/><path d='");
            for (int y = 0; y < side; y++) {
                for (int x = 0; x < side; x++) {
                    if (matrix.get(x, y)) {
                        svg.append('M').append(x).append(' ').append(y).append("h1v1h-1z");
                    }
                }
            }
            byte[] image = svg.append("'/></svg>").toString().getBytes(StandardCharsets.US_ASCII);
            String url = "data:image/svg+xml;base64," + Base64.getEncoder().encodeToString(image);
            return new PaymentVo(order.payNo(), order.appointmentId(), order.channel(), order.status(),
                    order.amount(), url, order.expiresAt(), order.refundStatus());
        } catch (WriterException ex) {
            throw GatewayHttp.unknown();
        }
    }
}
