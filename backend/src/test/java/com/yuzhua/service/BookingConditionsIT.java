package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.dto.AppointmentForm;
import com.yuzhua.entity.Appointment;
import com.yuzhua.it.MySqlITSupport;
import com.yuzhua.mapper.DoctorMapper;
import com.yuzhua.mapper.DoctorScheduleMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.Objects;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class BookingConditionsIT extends MySqlITSupport {
    @Autowired BookingConditions conditions;
    @Autowired DoctorMapper doctors;
    @Autowired DoctorScheduleMapper slots;
    @Autowired DoctorScheduleService schedules;

    @Test
    @Transactional
    void shownQuoteProtectsFeeAndAddressBeforeBooking() {
        var slot = Objects.requireNonNull(slots.selectById(IT_SCHEDULE_ID));
        var doctor = Objects.requireNonNull(doctors.selectById(IT_DOCTOR_ID));
        var shown = schedules.listBookable(IT_DOCTOR_ID, slot.getWorkDate(), 1).getFirst();
        String version = Objects.requireNonNull(shown.conditionVersion());
        var request = new AppointmentForm(FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID,
                "挂号", null, version, false, null, false, 1L);
        var order = new Appointment();
        conditions.verify(request, slot, doctor, order);
        assertThat(order.getConditionVersion()).isEqualTo(version);
        assertThat(order.getAddressSnapshot()).isEqualTo(conditions.load(1, false).address());
        doctor.setConsultationFee(new BigDecimal("99.00"));
        assertThatThrownBy(() -> conditions.verify(request, slot, doctor, new Appointment()))
                .isInstanceOf(BizException.class).hasMessageContaining("预约条件已变化");
        doctor.setConsultationFee(new BigDecimal("80.00"));
        jdbc.update("UPDATE clinic SET address='新地址' WHERE id=1");
        assertThatThrownBy(() -> conditions.verify(request, slot, doctor, new Appointment()))
                .isInstanceOf(BizException.class).hasMessageContaining("预约条件已变化");
        assertThat(order.getAddressSnapshot()).isNotEqualTo("新地址");
    }
}
