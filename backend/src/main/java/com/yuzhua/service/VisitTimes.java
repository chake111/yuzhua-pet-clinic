package com.yuzhua.service;

import com.yuzhua.domain.policy.VisitWindow;
import com.yuzhua.entity.DoctorSchedule;
import org.jspecify.annotations.Nullable;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Objects;

final class VisitTimes {
    static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    private VisitTimes() {}

    static LocalDateTime now() {
        return LocalDateTime.now(ZONE);
    }

    static VisitWindow window(DoctorSchedule s) {
        return VisitWindow.of(Objects.requireNonNull(s.getWorkDate()).atTime(Objects.requireNonNull(s.getStartTime())),
                s.getWorkDate().atTime(Objects.requireNonNull(s.getEndTime())),
                s.getBookingCutoff(), s.getCheckinOpenAt(), s.getCheckinDeadline());
    }

    static void set(DoctorSchedule s, @Nullable LocalDateTime cutoff, @Nullable LocalDateTime open,
                    @Nullable LocalDateTime deadline, int travelMinutes) {
        s.setBookingCutoff(cutoff);
        s.setCheckinOpenAt(open);
        s.setCheckinDeadline(deadline);
        VisitWindow v = window(s);
        v.validate(Objects.requireNonNull(s.getWorkDate()).atTime(Objects.requireNonNull(s.getEndTime())), travelMinutes);
        s.setBookingCutoff(v.cutoff());
        s.setCheckinOpenAt(v.open());
        s.setCheckinDeadline(v.deadline());
    }
}
