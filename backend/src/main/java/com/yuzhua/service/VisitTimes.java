package com.yuzhua.service;

import java.time.LocalDateTime;
import java.time.ZoneId;

final class VisitTimes {
    static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    private VisitTimes() {}

    static LocalDateTime now() {
        return LocalDateTime.now(ZONE);
    }
}
