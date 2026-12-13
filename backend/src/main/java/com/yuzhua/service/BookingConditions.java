package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.dto.AppointmentForm;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.Doctor;
import com.yuzhua.entity.DoctorSchedule;
import com.yuzhua.mapper.AdminUserMapper;
import com.yuzhua.security.ClinicContext;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class BookingConditions {
    private final JdbcTemplate db;

    record Terms(String address, List<Long> services) {}

    Terms load(long clinic, boolean lock) {
        long workspace = ClinicContext.workspaceId();
        String suffix = lock ? " FOR SHARE" : "";
        var addresses = db.queryForList("SELECT address FROM clinic WHERE id=? AND workspace_id=? AND status=1"
                + suffix, String.class, clinic, workspace);
        if (addresses.isEmpty()) {
            throw new BizException("该院区已暂停接诊");
        }
        var ids = db.queryForList("SELECT s.service_item_id FROM clinic_service_item s JOIN service_item i"
                + " ON s.workspace_id=i.workspace_id AND i.id=s.service_item_id AND i.status=1 WHERE s.workspace_id=?"
                + " AND s.clinic_id=? ORDER BY s.service_item_id" + suffix, Long.class, workspace, clinic);
        return new Terms(Objects.requireNonNull(addresses.getFirst()), ids.stream().map(Objects::requireNonNull).toList());
    }

    static String version(DoctorSchedule slot, Doctor doctor, Terms terms) {
        var times = VisitTimes.window(slot);
        String canonical = String.join("|", String.valueOf(slot.getId()), String.valueOf(doctor.getId()),
                String.valueOf(doctor.getClinicId()), String.valueOf(doctor.getDepartmentId()),
                String.valueOf(slot.getWorkDate()), String.valueOf(slot.getStartTime()), String.valueOf(slot.getEndTime()),
                String.valueOf(doctor.getConsultationFee()), times.cutoff().toString(), times.open().toString(),
                times.deadline().toString(), terms.services().toString(), terms.address());
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(canonical.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    boolean missingAccount(@Nullable Long doctor, boolean lock) {
        return db.queryForList("SELECT u.id FROM doctor d JOIN admin_user u ON " + AdminUserMapper.ACTIVE_ACCOUNT
                + " WHERE d.workspace_id=? AND d.id=? LIMIT 1" + (lock ? " FOR SHARE" : ""),
                Long.class, ClinicContext.workspaceId(), doctor).isEmpty();
    }

    void requireAccount(@Nullable Long doctor) {
        if (missingAccount(doctor, true)) {
            throw new BizException("请先为医生绑定并启用本院接诊账号");
        }
    }

    void verify(AppointmentForm form, DoctorSchedule slot, Doctor doctor, Appointment order) {
        long workspace = ClinicContext.workspaceId();
        if (!Objects.equals(slot.getClinicId(), doctor.getClinicId()) || doctor.getClinicId() == null
                || db.queryForList("SELECT id FROM department WHERE workspace_id=? AND id=? AND status=1"
                + " AND deleted=0 FOR SHARE", Long.class, workspace, doctor.getDepartmentId()).isEmpty()) {
            throw new BizException("科室或院区已调整，请重新选择");
        }
        requireAccount(doctor.getId());
        Terms terms = load(doctor.getClinicId(), true);
        String hash = version(slot, doctor, terms);
        if ((form.conditionVersion() != null || workspace != 1) && !hash.equals(form.conditionVersion())) {
            throw new BizException("预约条件已变化，请重新核对院区、时间、服务和费用");
        }
        if (form.serviceItemId() != null && !terms.services().contains(form.serviceItemId())) {
            throw new BizException("该院区暂不支持所选服务");
        }
        // The caller holds the pet row lock under READ COMMITTED.
        if (!db.queryForList("""
                SELECT id FROM appointment WHERE workspace_id=? AND pet_id=? AND appointment_date=?
                AND deleted=0 AND status IN (0,1) AND start_time < ? AND end_time > ? LIMIT 1
                """, Long.class, workspace, form.petId(), slot.getWorkDate(), slot.getEndTime(), slot.getStartTime()).isEmpty()) {
            throw new BizException("该宠物在此时间已有预约，请先在我的预约中核对");
        }
        order.setAddressSnapshot(terms.address());
        order.setConditionVersion(hash);
    }
}
