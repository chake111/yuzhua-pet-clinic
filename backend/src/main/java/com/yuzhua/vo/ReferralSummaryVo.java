package com.yuzhua.vo;

import java.time.LocalDateTime;

public record ReferralSummaryVo(String summary, String serviceName, LocalDateTime expiresAt) {
}
