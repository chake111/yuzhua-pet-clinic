package com.yuzhua.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.spring.service.impl.ServiceImpl;
import com.yuzhua.common.BatchLookup;
import com.yuzhua.common.BizException;
import com.yuzhua.common.PageResult;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.dto.DoctorForm;
import com.yuzhua.dto.AdminDoctorQuery;
import com.yuzhua.dto.ClientDoctorQuery;
import com.yuzhua.entity.AdminUser;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.ConsultSession;
import com.yuzhua.entity.Department;
import com.yuzhua.entity.Doctor;
import com.yuzhua.entity.DoctorReview;
import com.yuzhua.entity.DoctorSchedule;
import com.yuzhua.entity.MedicalRecord;
import com.yuzhua.mapper.AdminUserMapper;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.mapper.ConsultSessionMapper;
import com.yuzhua.mapper.DepartmentMapper;
import com.yuzhua.mapper.DoctorMapper;
import com.yuzhua.mapper.DoctorReviewMapper;
import com.yuzhua.mapper.DoctorScheduleMapper;
import com.yuzhua.mapper.MedicalRecordMapper;
import com.yuzhua.consult.ws.DoctorPresenceGateway;
import com.yuzhua.vo.AdminDoctorDetailVo;
import com.yuzhua.vo.DoctorVo;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.HashMap;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class DoctorService extends ServiceImpl<DoctorMapper, Doctor> {

    private static final int MAX_TOP_LIMIT = 50;
    private static final int LAST_SLOT_DAY = 6;
    private static final int DEFAULT_SORT = 99;
    private static final BigDecimal MAX_CONSULTATION_FEE = new BigDecimal("9999");

    private final DepartmentMapper departmentMapper;
    private final DoctorScheduleMapper scheduleMapper;
    private final AppointmentMapper appointmentMapper;
    private final MedicalRecordMapper recordMapper;
    private final ConsultSessionMapper sessionMapper;
    private final DoctorReviewMapper reviewMapper;
    private final AdminUserMapper adminUserMapper;
    private final DoctorPresenceGateway socketRegistry;
    private final FileStorageService fileStorage;

    public PageResult<DoctorVo> pageVisible(ClientDoctorQuery query) {
        return pageVo(query, EnableStatus.ENABLED);
    }

    public PageResult<DoctorVo> pageForAdmin(AdminDoctorQuery query) {
        return pageVo(query, query.getStatus());
    }

    private PageResult<DoctorVo> pageVo(ClientDoctorQuery q, @Nullable EnableStatus status) {
        LambdaQueryWrapper<Doctor> qw = Wrappers.<Doctor>lambdaQuery()
                .eq(q.getDepartmentId() != null, Doctor::getDepartmentId, q.getDepartmentId())
                .eq(status != null, Doctor::getStatus, status)
                .and(q.getKeyword() != null && !q.getKeyword().isBlank(), w -> w
                        .like(Doctor::getName, q.getKeyword())
                        .or().like(Doctor::getSpecialty, q.getKeyword())
                        .or().like(Doctor::getTitle, q.getKeyword()));
        LocalDateTime now = LocalDateTime.now();
        qw.eq(Boolean.TRUE.equals(q.getOnlineOnly()), Doctor::getOnlineStatus, 1);
        if (Boolean.TRUE.equals(q.getHasSlots())) {
            qw.eq(Doctor::getStatus, EnableStatus.ENABLED)
                    .apply("id IN (SELECT doctor_id FROM doctor_schedule WHERE status = 1 AND remain_num > 0 "
                            + "AND work_date BETWEEN {0} AND {1} AND (work_date > {0} OR end_time >= {2}))",
                            now.toLocalDate(), now.toLocalDate().plusDays(LAST_SLOT_DAY), now.toLocalTime());
        }
        applySort(qw, q.getSort());

        Page<Doctor> page = page(new Page<>(q.getPageNum(), q.getPageSize()), qw);
        Map<Long, Department> dict = departmentNames(page.getRecords());
        List<DoctorVo> rows = catalog(page.getRecords(), dict, now);
        return PageResult.of(page, rows);
    }

    public DoctorVo detail(Long id) {
        Doctor d = require(id);
        return toVo(d, departmentNames(List.of(d)));
    }

    public AdminDoctorDetailVo detailForAdmin(Long id) {
        Doctor d = require(id);
        Department dept = d.getDepartmentId() == null ? null : departmentMapper.selectById(d.getDepartmentId());
        return new AdminDoctorDetailVo(
                Objects.requireNonNull(d.getId()),
                Objects.requireNonNull(d.getName()),
                d.getAvatar(),
                d.getGender(),
                d.getPhone(),
                d.getTitle(),
                Objects.requireNonNull(d.getDepartmentId()),
                d.getSpecialty(),
                d.getIntroduction(),
                d.getWorkYears(),
                d.getConsultationFee(),
                d.getRating(),
                d.getReviewCount(),
                d.getAppointmentCount(),
                d.getOnlineStatus(),
                d.getStatus(),
                d.getSort(),
                d.getCreateTime(),
                dept == null ? null : dept.getName(),
                dept == null ? null : dept.getIcon()
        );
    }

    public List<DoctorVo> listTopVisible(int limit) {
        List<Doctor> list = list(Wrappers.<Doctor>lambdaQuery()
                .eq(Doctor::getStatus, EnableStatus.ENABLED)
                .orderByAsc(Doctor::getSort)
                .orderByDesc(Doctor::getRating)
                .last("LIMIT " + Math.max(1, Math.min(limit, MAX_TOP_LIMIT))));
        Map<Long, Department> dict = departmentNames(list);
        return catalog(list, dict, LocalDateTime.now());
    }

    private List<DoctorVo> catalog(List<Doctor> doctors, Map<Long, Department> dict, LocalDateTime now) {
        if (doctors.isEmpty()) return List.of();
        var schedules = scheduleMapper.selectList(Wrappers.<DoctorSchedule>lambdaQuery()
                .in(DoctorSchedule::getDoctorId, BatchLookup.ids(doctors, Doctor::getId))
                .eq(DoctorSchedule::getStatus, EnableStatus.ENABLED)
                .gt(DoctorSchedule::getRemainNum, 0)
                .between(DoctorSchedule::getWorkDate, now.toLocalDate(), now.toLocalDate().plusDays(LAST_SLOT_DAY))
                .and(w -> w.gt(DoctorSchedule::getWorkDate, now.toLocalDate()).or().ge(DoctorSchedule::getEndTime, now.toLocalTime()))
                .orderByAsc(DoctorSchedule::getWorkDate).orderByAsc(DoctorSchedule::getPeriod));
        Map<Long, DoctorSchedule> first = new HashMap<>();
        Map<Long, Integer> totals = new HashMap<>();
        for (DoctorSchedule slot : schedules) {
            Long id = Objects.requireNonNull(slot.getDoctorId());
            first.putIfAbsent(id, slot);
            totals.merge(id, Objects.requireNonNull(slot.getRemainNum()), Integer::sum);
        }
        return doctors.stream().map(d -> d.getStatus() == EnableStatus.ENABLED
                ? toVo(d, dict, first.get(d.getId()), totals.getOrDefault(d.getId(), 0))
                : toVo(d, dict)).toList();
    }

    public Doctor require(Long id) {
        Doctor d = getById(id);
        if (d == null) {
            throw BizException.notFound("医生");
        }
        return d;
    }

    /**
     * 在 READ_COMMITTED 下经 {@code requireDepartment}（持 {@code selectByIdForUpdate} 科室行锁）校验科室存在后创建医生，防止与删科并发形成悬空归属；
     * 排序默认 {@code DEFAULT_SORT}，{@code status} 默认 {@code EnableStatus.ENABLED}。
     */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public DoctorVo create(DoctorForm form) {
        requireName(form.name());
        requireDepartment(form.departmentId());
        requireFee(form.consultationFee());
        if (form.status() != null) {
            requireStatus(form.status());
        }
        Doctor d = new Doctor();
        d.setName(form.name());
        fileStorage.validateSingleUploadUrl(form.avatar());
        d.setAvatar(form.avatar());
        d.setGender(form.gender());
        d.setPhone(form.phone());
        d.setTitle(form.title());
        d.setDepartmentId(form.departmentId());
        d.setSpecialty(form.specialty());
        d.setIntroduction(form.introduction());
        d.setWorkYears(form.workYears());
        d.setConsultationFee(form.consultationFee());
        d.setRating(new BigDecimal("5.0"));
        d.setReviewCount(0);
        d.setAppointmentCount(0);
        d.setOnlineStatus(0);
        d.setStatus(form.status() == null ? EnableStatus.ENABLED : form.status());
        d.setSort(form.sort() == null ? DEFAULT_SORT : form.sort());
        save(d);
        return toVo(d, departmentNames(List.of(d)));
    }

    /**
     * 评分、接诊量、在线状态由评价、完成预约和 WebSocket 维护，请求体里也没有这些字段；
     * 状态不在通用更新里写，停诊/恢复还要同步在线标志，统一走 applyStatus。
     */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void update(Long id, DoctorForm form) {
        require(id);
        requireName(form.name());
        requireDepartment(form.departmentId());
        requireFee(form.consultationFee());
        EnableStatus status = form.status();
        if (status != null) {
            requireStatus(status);
        }
        Doctor row = new Doctor();
        row.setId(id);
        row.setName(form.name());
        fileStorage.validateSingleUploadUrl(form.avatar());
        row.setAvatar(form.avatar());
        row.setGender(form.gender());
        row.setPhone(form.phone());
        row.setTitle(form.title());
        row.setDepartmentId(form.departmentId());
        row.setSpecialty(form.specialty());
        row.setIntroduction(form.introduction());
        row.setWorkYears(form.workYears());
        row.setConsultationFee(form.consultationFee());
        row.setSort(form.sort());
        updateById(row);
        if (status != null) {
            applyStatus(id, status);
        }
    }

    /**
     * 停诊 / 恢复出诊。停诊只挡住将来的号，
     * 已经约出去的单子和排班行保持原样，由前台电话联系改约。
     */
    @Transactional
    public void changeStatus(Long id, @Nullable EnableStatus status) {
        require(id);
        applyStatus(id, status);
    }

    private void applyStatus(Long id, @Nullable EnableStatus status) {
        requireStatus(status);
        update(Wrappers.<Doctor>lambdaUpdate()
                .set(Doctor::getStatus, status)
                .set(Doctor::getOnlineStatus, status == EnableStatus.ENABLED && socketRegistry.doctorConnected(id) ? 1 : 0)
                .eq(Doctor::getId, id));
    }

    private static void requireStatus(@Nullable EnableStatus status) {
        if (status == null) {
            throw new BizException("状态只能是停诊或出诊");
        }
    }

    /** 锁定已停诊医生，确认无关联排班、业务记录与后台账号后删除。 */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void remove(Long id) {
        Doctor doctor = baseMapper.selectByIdForUpdate(id);
        if (doctor == null) {
            throw BizException.notFound("医生");
        }
        if (doctor.getStatus() != EnableStatus.DISABLED) {
            throw new BizException("请先停诊后再删除医生");
        }
        if (scheduleMapper.selectCount(Wrappers.<DoctorSchedule>lambdaQuery().eq(DoctorSchedule::getDoctorId, id)) > 0
                || appointmentMapper.selectCount(Wrappers.<Appointment>lambdaQuery().eq(Appointment::getDoctorId, id)) > 0
                || recordMapper.selectCount(Wrappers.<MedicalRecord>lambdaQuery().eq(MedicalRecord::getDoctorId, id)) > 0
                || sessionMapper.selectCount(Wrappers.<ConsultSession>lambdaQuery().eq(ConsultSession::getDoctorId, id)) > 0
                || reviewMapper.selectCount(Wrappers.<DoctorReview>lambdaQuery().eq(DoctorReview::getDoctorId, id)) > 0
                || adminUserMapper.selectCount(Wrappers.<AdminUser>lambdaQuery().eq(AdminUser::getDoctorId, id)) > 0) {
            throw new BizException("医生有关联排班、业务记录或后台账号，请使用停诊保留档案");
        }
        removeById(id);
    }

    /** 用医生行锁串行化统计重算与评价写入，避免并发聚合交叉覆盖。 */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void refreshStats(Long doctorId) {
        baseMapper.selectByIdForUpdate(doctorId);
        baseMapper.refreshStats(doctorId);
        baseMapper.refreshAppointmentCount(doctorId);
    }

    private void applySort(LambdaQueryWrapper<Doctor> qw, @Nullable String sort) {
        switch (sort == null ? "" : sort) {
            case "fee_asc" -> qw.orderByAsc(Doctor::getConsultationFee).orderByAsc(Doctor::getId);
            case "rating" -> qw.orderByDesc(Doctor::getRating).orderByDesc(Doctor::getReviewCount);
            case "appointment" -> qw.orderByDesc(Doctor::getAppointmentCount);
            default -> qw.orderByAsc(Doctor::getSort).orderByAsc(Doctor::getId);
        }
    }

    private void requireName(@Nullable String name) {
        if (name == null || name.isBlank()) {
            throw new BizException("请填写医生姓名");
        }
    }

    static void requireFee(@Nullable BigDecimal fee) {
        if (fee == null || fee.signum() < 0 || fee.compareTo(MAX_CONSULTATION_FEE) > 0
                || fee.stripTrailingZeros().scale() > 2) {
            throw new BizException("问诊费须为 0～9999 元，最多两位小数");
        }
    }

    // 原因: 与删科共用科室行锁串行化校验与写入；若将来需锁多科室须按 ID 升序加锁
    private void requireDepartment(@Nullable Long departmentId) {
        if (departmentId == null) {
            throw new BizException("请选择所属科室");
        }
        if (departmentMapper.selectByIdForUpdate(departmentId) == null) {
            throw BizException.notFound("科室");
        }
    }

    private Map<Long, Department> departmentNames(List<Doctor> doctors) {
        return BatchLookup.mapByIds(departmentMapper::selectBatchIds,
                BatchLookup.ids(doctors, Doctor::getDepartmentId), Department::getId);
    }

    private static DoctorVo toVo(Doctor d, Map<Long, Department> dict) {
        return toVo(d, dict, null, null);
    }

    private static DoctorVo toVo(Doctor d, Map<Long, Department> dict,
                                  @Nullable DoctorSchedule first, @Nullable Integer total) {
        Department dept = dict.get(d.getDepartmentId());
        return new DoctorVo(
                Objects.requireNonNull(d.getId()),
                Objects.requireNonNull(d.getName()),
                d.getAvatar(),
                d.getGender(),
                d.getTitle(),
                Objects.requireNonNull(d.getDepartmentId()),
                d.getSpecialty(),
                d.getIntroduction(),
                d.getWorkYears(),
                d.getConsultationFee(),
                d.getRating(),
                d.getReviewCount(),
                d.getAppointmentCount(),
                d.getOnlineStatus(),
                d.getStatus(),
                d.getSort(),
                d.getCreateTime(),
                dept == null ? null : dept.getName(),
                dept == null ? null : dept.getIcon(),
                first == null ? null : first.getWorkDate(),
                first == null ? null : first.getPeriod(),
                first == null ? null : first.getRemainNum(),
                total
        );
    }
}
