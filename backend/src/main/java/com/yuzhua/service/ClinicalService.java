package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.common.PageResult;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.ConsultSessionStatus;
import com.yuzhua.domain.enums.PayStatus;
import com.yuzhua.dto.PageQuery;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.ConsultSession;
import com.yuzhua.entity.Pet;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.mapper.ConsultSessionMapper;
import com.yuzhua.mapper.PetMapper;
import com.yuzhua.security.UserContext;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.vo.ClinicalPetVo;
import com.yuzhua.vo.MedicalRecordVo;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Objects;

@Service
@RequiredArgsConstructor
public class ClinicalService {
    private final AppointmentMapper appointments;
    private final ConsultSessionMapper sessions;
    private final PetMapper pets;
    private final MedicalRecordService records;
    private final ClinicalGrantService grants;

    @Transactional(readOnly = true)
    public ClinicalPetVo clinical(Long petId, @Nullable Long appointmentId, @Nullable Long sessionId) {
        Pet p = authorize(petId, appointmentId, sessionId);
        return new ClinicalPetVo(petId, Objects.requireNonNull(p.getName()), Objects.requireNonNull(p.getSpecies()),
                p.getBreed(), p.getGender(), p.getBirthday(), PetService.deriveAgeMonth(p.getBirthday(), p.getAgeMonth()),
                p.getWeight(), p.getIsNeutered(), p.getVaccineStatus(), p.getDewormFlag(), p.getAllergy(), p.getMedicalHistory());
    }

    @Transactional
    public PageResult<MedicalRecordVo> history(Long petId, @Nullable Long appointmentId, @Nullable Long sessionId, PageQuery page) {
        Pet pet = authorize(petId, appointmentId, sessionId);
        var actor = UserContext.require();
        Long scope = ClinicContext.clinicId();
        boolean allowed = actor.isDoctor() && grants.audit(UserContext.requireDoctorId(), petId, appointmentId, sessionId);
        try {
            if (allowed) {
                ClinicContext.set(actor.getWorkspaceId(), null);
            }
            return records.clinicalHistory(petId, Objects.requireNonNull(pet.getUserId()), appointmentId, page);
        } finally {
            ClinicContext.set(actor.getWorkspaceId(), scope);
        }
    }

    private Pet authorize(Long petId, @Nullable Long appointmentId, @Nullable Long sessionId) {
        if (appointmentId != null && sessionId != null) throw new BizException("请指定单一接诊来源");
        if (UserContext.require().isClinicAdmin()) {
            throw BizException.forbidden("院区前台仅可查看服务档案");
        }
        Long owner = null;
        if (!UserContext.require().isAdmin()) {
            if (!UserContext.require().isDoctor()) throw BizException.forbidden("仅接诊医生可查看");
            Long doctor = UserContext.requireDoctorId();
            if (appointmentId != null) owner = appointmentOwner(petId, doctor, appointments.selectById(appointmentId));
            if (sessionId != null) owner = sessionOwner(petId, doctor, sessions.selectById(sessionId));
            if (owner == null) throw BizException.forbidden("当前没有该宠物的有效接诊记录");
        }
        Pet pet = pets.selectById(petId);
        if (pet == null || (owner != null && !owner.equals(pet.getUserId()))) throw BizException.notFound("宠物档案");
        return pet;
    }

    private static @Nullable Long appointmentOwner(Long petId, Long doctor, @Nullable Appointment a) {
        if (a != null && a.getStatus() == AppointmentStatus.ACCEPTED && a.getPayStatus() == PayStatus.PAID
                && doctor.equals(a.getDoctorId()) && petId.equals(a.getPetId())) return a.getUserId();
        return null;
    }

    private static @Nullable Long sessionOwner(Long petId, Long doctor, @Nullable ConsultSession s) {
        if (s != null && s.getStatus() == ConsultSessionStatus.ACTIVE
                && s.getModerateStatus() == ConsultModerationStatus.NORMAL
                && doctor.equals(s.getDoctorId()) && petId.equals(s.getPetId())) return s.getUserId();
        return null;
    }
}
