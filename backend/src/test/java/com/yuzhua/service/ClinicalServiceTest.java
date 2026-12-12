package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.ConsultSessionStatus;
import com.yuzhua.domain.enums.PayStatus;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.dto.PageQuery;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.ConsultSession;
import com.yuzhua.entity.Pet;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.mapper.ConsultSessionMapper;
import com.yuzhua.mapper.PetMapper;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ClinicalServiceTest {
    private final AppointmentMapper appointments = mock(AppointmentMapper.class);
    private final ConsultSessionMapper sessions = mock(ConsultSessionMapper.class);
    private final PetMapper pets = mock(PetMapper.class);
    private final MedicalRecordService records = mock(MedicalRecordService.class);
    private final ClinicalService service = new ClinicalService(appointments, sessions, pets, records,
            org.mockito.Mockito.mock(ClinicalGrantService.class));

    @BeforeEach
    void setup() {
        UserContext.set(new LoginUser(1L, "doctor", "医生", null, TokenType.ADMIN, UserRole.DOCTOR, 12L, 1, null));
        Pet p = new Pet();
        p.setId(7L);
        p.setName("阿宝");
        p.setUserId(3L);
        p.setSpecies("猫");
        p.setAllergy("过敏记录");
        when(pets.selectById(7L)).thenReturn(p);
    }

    @AfterEach
    void clear() {
        UserContext.clear();
    }

    @Test
    void appointmentMustBePaidAndActive() {
        Appointment a = new Appointment();
        a.setPetId(7L);
        a.setDoctorId(12L);
        a.setUserId(3L);
        a.setPayStatus(PayStatus.PAID);
        when(appointments.selectById(4L)).thenReturn(a);
        for (AppointmentStatus status : AppointmentStatus.values()) {
            a.setStatus(status);
            if (status == AppointmentStatus.ACCEPTED) {
                assertThat(service.clinical(7L, 4L, null).allergy()).isEqualTo("过敏记录");
                PageQuery q = new PageQuery();
                service.history(7L, 4L, null, q);
                verify(records).clinicalHistory(7L, 3L, 4L, q);
            } else {
                assertThatThrownBy(() -> service.history(7L, 4L, null, new PageQuery())).isInstanceOf(BizException.class);
            }
        }
        a.setStatus(AppointmentStatus.ACCEPTED);
        a.setPayStatus(PayStatus.UNPAID);
        assertThatThrownBy(() -> service.clinical(7L, 4L, null)).isInstanceOf(BizException.class);
        a.setPayStatus(PayStatus.PAID);
        a.setDoctorId(33L);
        assertThatThrownBy(() -> service.clinical(7L, 4L, null)).isInstanceOf(BizException.class);
    }

    @Test
    void consultRequiresActiveUnmoderatedMembershipOnEveryRequest() {
        ConsultSession s = new ConsultSession();
        s.setPetId(7L);
        s.setDoctorId(12L);
        s.setUserId(3L);
        s.setStatus(ConsultSessionStatus.ACTIVE);
        s.setModerateStatus(ConsultModerationStatus.NORMAL);
        when(sessions.selectById(4L)).thenReturn(s);
        assertThat(service.clinical(7L, null, 4L).name()).isEqualTo("阿宝");
        assertThatThrownBy(() -> service.clinical(8L, null, 4L)).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> service.clinical(7L, 1L, 4L)).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> service.clinical(7L, null, null)).isInstanceOf(BizException.class);
        s.setModerateStatus(ConsultModerationStatus.INVALID);
        assertThatThrownBy(() -> service.clinical(7L, null, 4L)).isInstanceOf(BizException.class);
        s.setModerateStatus(ConsultModerationStatus.NORMAL);
        s.setStatus(ConsultSessionStatus.CLOSED);
        assertThatThrownBy(() -> service.clinical(7L, null, 4L)).isInstanceOf(BizException.class);
        UserContext.set(new LoginUser(2L, "admin", "管理员", null, TokenType.ADMIN, UserRole.ADMIN, null, 1, null));
        assertThat(service.clinical(7L, null, null).id()).isEqualTo(7L);
    }
}
