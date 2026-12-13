package com.yuzhua.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.yuzhua.common.BizException;
import com.yuzhua.consult.ws.SlotChanged;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.CancelSource;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.domain.enums.PayStatus;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.DoctorSchedule;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.mapper.DoctorScheduleMapper;
import com.yuzhua.vo.ClinicCancellationVo;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class ClinicCancellationService {
    private final AppointmentMapper orders;
    private final DoctorScheduleMapper slots;
    private final AppointmentService appointments;
    private final AppointmentLedger ledger;
    private final ApplicationEventPublisher events;

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ClinicCancellationVo cancel(Long id, @Nullable String reason) {
        if (reason == null || reason.isBlank()) {
            throw new BizException("请填写停诊原因");
        }
        // 原因: 退号路径的加锁顺序是预约、排班。锁住排班后重读以覆盖并发提交的新号。
        var prior = affected(id);
        DoctorSchedule s = slots.selectByIdForUpdate(id);
        if (s == null) {
            throw BizException.notFound("排班");
        }
        if (s.getClinicCancelledAt() != null) {
            return new ClinicCancellationVo(List.of(), List.of(), prior.stream()
                    .filter(ClinicCancellationService::needsHandover)
                    .map(a -> Objects.requireNonNull(a.getId())).toList());
        }
        slots.update(null, Wrappers.<DoctorSchedule>lambdaUpdate()
                .set(DoctorSchedule::getStatus, EnableStatus.DISABLED)
                .set(DoctorSchedule::getClinicCancelledAt, ledger.now())
                .eq(DoctorSchedule::getId, id));
        List<Long> closed = new ArrayList<>();
        List<Long> refunded = new ArrayList<>();
        List<Long> manual = new ArrayList<>();
        for (Appointment a : affected(id)) {
            Long orderId = Objects.requireNonNull(a.getId());
            if (needsHandover(a)) {
                manual.add(orderId);
                ledger.action(a, "CLINIC_MANUAL", reason, null);
                continue;
            }
            appointments.cancelLocked(a, "院方停诊：" + reason.strip(), CancelSource.CLINIC);
            (a.getPayStatus() == PayStatus.PAID ? refunded : closed).add(orderId);
        }
        events.publishEvent(new SlotChanged(id));
        return new ClinicCancellationVo(closed, refunded, manual);
    }

    static boolean needsHandover(Appointment a) {
        return a.getStatus() == AppointmentStatus.ACCEPTED || a.getCheckedInAt() != null;
    }

    private List<Appointment> affected(Long id) {
        return orders.selectList(Wrappers.<Appointment>lambdaQuery()
                .eq(Appointment::getScheduleId, id)
                .in(Appointment::getStatus, AppointmentStatus.PENDING, AppointmentStatus.ACCEPTED)
                .orderByAsc(Appointment::getId)
                .last("FOR UPDATE"));
    }
}
