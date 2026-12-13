package com.yuzhua.domain.policy;

import com.yuzhua.common.BizException;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class VisitWindowTest {
    private static final LocalDateTime START = LocalDateTime.parse("2026-12-12T14:00:00");
    private static final LocalDateTime END = LocalDateTime.parse("2026-12-12T18:00:00");

    @Test
    void cutoffIsExclusiveAndCoversTravel() {
        var times = VisitWindow.of(START, END, null, null, null);
        times.validate(END, 8);
        assertTrue(times.bookable(END.minusHours(1).minusSeconds(1)));
        assertFalse(times.bookable(END.minusHours(1)));
        assertThrows(BizException.class, () -> times.validate(END, 9));
        assertThrows(BizException.class, () -> VisitWindow.of(START, END, null, END, null).validate(END, 8));
    }

    @Test
    void checkInIncludesOpeningAndExcludesDeadline() {
        var times = VisitWindow.of(START, END, null, null, null);
        VisitWindow.requireOpen(times.open(), times.deadline(), START.minusMinutes(30));
        assertThrows(BizException.class, () -> VisitWindow.requireOpen(times.open(), times.deadline(), END.minusMinutes(20)));
        assertThrows(BizException.class, () -> VisitWindow.requireOpen(times.open(), times.deadline(), START.minusMinutes(31)));
    }
}
