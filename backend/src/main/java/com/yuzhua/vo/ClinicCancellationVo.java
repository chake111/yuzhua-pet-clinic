package com.yuzhua.vo;

import java.util.List;

public record ClinicCancellationVo(List<Long> closed, List<Long> refunded, List<Long> manual) {
    public ClinicCancellationVo {
        closed = List.copyOf(closed);
        refunded = List.copyOf(refunded);
        manual = List.copyOf(manual);
    }
}
