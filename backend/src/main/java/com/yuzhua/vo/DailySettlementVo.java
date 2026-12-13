package com.yuzhua.vo;

import java.math.BigDecimal;

public record DailySettlementVo(BigDecimal received, BigDecimal refunded, BigDecimal refunding, BigDecimal net,
                                long patientCancelled, long clinicCancelled, long timedOut) {}
