package com.yuzhua.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.spring.service.impl.ServiceImpl;
import com.yuzhua.consult.ws.SlotChanged;
import com.yuzhua.common.BatchLookup;
import com.yuzhua.common.BizException;
import com.yuzhua.common.PageResult;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.domain.enums.SchedulePeriod;
import com.yuzhua.domain.policy.SchedulePolicy;
import com.yuzhua.dto.PageQuery;
import com.yuzhua.dto.ScheduleBatchForm;
import com.yuzhua.dto.ScheduleEditForm;
import com.yuzhua.dto.ScheduleForm;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.Department;
import com.yuzhua.entity.Doctor;
import com.yuzhua.entity.DoctorSchedule;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.mapper.DepartmentMapper;
import com.yuzhua.mapper.DoctorMapper;
import com.yuzhua.mapper.DoctorScheduleMapper;
import com.yuzhua.vo.ScheduleBatchSummaryVo;
import com.yuzhua.vo.ScheduleVo;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class DoctorScheduleService extends ServiceImpl<DoctorScheduleMapper, DoctorSchedule> {

    private static final int DEFAULT_BOOKABLE_DAYS = 7;
    private static final int MAX_BOOKABLE_DAYS = 30;

    private final DoctorMapper doctorMapper;
    private final AppointmentMapper appointmentMapper;
    private final DepartmentMapper departmentMapper;
    private final ApplicationEventPublisher events;
    private final BookingConditions conditions;
    @Value("${yuzhua.arrival-buffer-minutes:8}")
    private int travelMinutes;

    public List<ScheduleVo> listBookable(Long doctorId, @Nullable LocalDate from, @Nullable Integer days) {
        Doctor doctor = doctorMapper.selectById(doctorId);
        if (doctor == null || doctor.getStatus() != EnableStatus.ENABLED || conditions.missingAccount(doctorId, false)) {
            return List.of();
        }
        LocalDate start = from == null ? LocalDate.now() : from;
        int span = days == null ? DEFAULT_BOOKABLE_DAYS : Math.max(1, Math.min(days, MAX_BOOKABLE_DAYS));
        List<DoctorSchedule> rows = list(Wrappers.<DoctorSchedule>lambdaQuery()
                .eq(DoctorSchedule::getDoctorId, doctorId)
                .eq(DoctorSchedule::getStatus, EnableStatus.ENABLED)
                .ge(DoctorSchedule::getWorkDate, start)
                .le(DoctorSchedule::getWorkDate, start.plusDays(span - 1L))
                .orderByAsc(DoctorSchedule::getWorkDate)
                .orderByAsc(DoctorSchedule::getPeriod));
        Map<Long, Doctor> doctorDict = Map.of(doctorId, doctor);
        Map<Long, Department> deptDict = departmentsOf(doctorDict.values());
        Map<Long, BookingConditions.Terms> terms = new HashMap<>();
        return rows.stream().map(s -> toVo(s, doctorDict, deptDict, null, terms)).collect(Collectors.toList());
    }

    public PageResult<ScheduleVo> pageAdmin(@Nullable Long doctorId, @Nullable LocalDate start, @Nullable LocalDate end,
                                            @Nullable EnableStatus status, PageQuery query, boolean ascending) {
        LambdaQueryWrapper<DoctorSchedule> qw = Wrappers.<DoctorSchedule>lambdaQuery()
                .eq(doctorId != null, DoctorSchedule::getDoctorId, doctorId)
                .ge(start != null, DoctorSchedule::getWorkDate, start)
                .le(end != null, DoctorSchedule::getWorkDate, end)
                .eq(status != null, DoctorSchedule::getStatus, status)
                .orderBy(true, ascending, DoctorSchedule::getWorkDate)
                .orderByAsc(DoctorSchedule::getPeriod)
                .orderByAsc(DoctorSchedule::getDoctorId);
        Page<DoctorSchedule> page = page(new Page<>(query.getPageNum(), query.getPageSize()), qw);
        Map<Long, Doctor> doctors = doctorsOf(page.getRecords());
        Map<Long, Department> depts = departmentsOf(doctors.values());
        Map<Long, Long> refs = refCounts(page.getRecords());
        Map<Long, BookingConditions.Terms> terms = new HashMap<>();
        return PageResult.of(page, s -> toVo(s, doctors, depts, refs.getOrDefault(s.getId(), 0L), terms));
    }

    @Transactional
    public ScheduleVo create(ScheduleForm req) {
        requireSchedulable(req.doctorId());
        checkSlotSanity(req.workDate(), req.startTime(), req.endTime());
        SchedulePolicy.validateTimeRange(req.period(), req.startTime(), req.endTime());
        if (exists(Wrappers.<DoctorSchedule>lambdaQuery()
                .eq(DoctorSchedule::getDoctorId, req.doctorId())
                .eq(DoctorSchedule::getWorkDate, req.workDate())
                .eq(DoctorSchedule::getPeriod, req.period()))) {
            throw new BizException("该医生在这一天的这个时段已经排过班了");
        }
        DoctorSchedule s = new DoctorSchedule();
        s.setDoctorId(req.doctorId());
        s.setClinicId(requireDoctor(req.doctorId()).getClinicId());
        s.setWorkDate(req.workDate());
        s.setPeriod(req.period());
        s.setStartTime(req.startTime());
        s.setEndTime(req.endTime());
        s.setTotalNum(req.totalNum());
        s.setRemainNum(req.totalNum());
        s.setStatus(req.status() == null ? EnableStatus.ENABLED : req.status());
        VisitTimes.set(s, req.bookingCutoff(), req.checkinOpenAt(), req.checkinDeadline(), travelMinutes);
        save(s);
        Map<Long, Doctor> doctors = doctorsOf(List.of(s));
        return toVo(s, doctors, departmentsOf(doctors.values()), null, new HashMap<>());
    }

    @Transactional
    public void update(Long id, ScheduleEditForm req) {
        DoctorSchedule cur = baseMapper.selectByIdForUpdate(id);
        if (cur == null) {
            throw BizException.notFound("排班");
        }
        if (req.expectedTotalNum() != null && (!req.expectedTotalNum().equals(cur.getTotalNum())
                || !isSameSlot(cur, req) || isTimeChanged(cur, req))) {
            throw new BizException("排班已变更，请刷新后重新核对");
        }
        if (cur.getClinicCancelledAt() != null) {
            throw new BizException("已停诊的排班无法修改");
        }
        validateUpdateFields(id, cur, req);
        int booked = appointmentMapper.selectCount(Wrappers.<Appointment>lambdaQuery()
                .eq(Appointment::getScheduleId, id)
                .ne(Appointment::getStatus, AppointmentStatus.CANCELLED)).intValue();
        Integer totalNum = req.totalNum();
        if (totalNum == null || totalNum < booked) {
            throw new BizException("该时段已有 " + booked + " 个有效预约，总量不能改到 " + booked + " 以下");
        }
        DoctorSchedule s = new DoctorSchedule();
        s.setId(id);
        s.setDoctorId(req.doctorId());
        s.setClinicId(requireDoctor(req.doctorId()).getClinicId());
        s.setWorkDate(req.workDate());
        s.setPeriod(req.period());
        s.setStartTime(req.startTime());
        s.setEndTime(req.endTime());
        s.setTotalNum(totalNum);
        s.setRemainNum(totalNum - booked);
        if (isTimeChanged(cur, req) || !isSameSlot(cur, req) || req.bookingCutoff() != null
                || req.checkinOpenAt() != null || req.checkinDeadline() != null) {
            VisitTimes.set(s, req.bookingCutoff(), req.checkinOpenAt(), req.checkinDeadline(), travelMinutes);
        }
        updateById(s);
        events.publishEvent(new SlotChanged(id));
    }

    private void validateUpdateFields(Long id, DoctorSchedule cur, ScheduleEditForm req) {
        if (!Objects.equals(cur.getWorkDate(), req.workDate())) {
            if (req.workDate() == null) {
                throw new BizException("请选择排班日期");
            }
            checkDateNotPast(req.workDate());
        }
        SchedulePolicy.validateTimeOrder(req.startTime(), req.endTime());
        SchedulePolicy.validatePeriod(req.period());
        boolean sameSlot = isSameSlot(cur, req);
        if (!sameSlot && existsSlot(id, req)) {
            throw new BizException("该医生在这一天的这个时段已经排过班了");
        }
        boolean movesAttribution = !sameSlot || isTimeChanged(cur, req);
        validateAttributionAndDoctor(id, req.doctorId(), movesAttribution);
        if (!Objects.equals(cur.getPeriod(), req.period()) || isTimeChanged(cur, req)) {
            SchedulePolicy.validateTimeRange(req.period(), req.startTime(), req.endTime());
        }
    }

    private void validateAttributionAndDoctor(Long id, @Nullable Long doctorId, boolean movesAttribution) {
        long refs = referencedById(id);
        if (refs > 0 && movesAttribution) {
            throw new BizException("该时段已有 " + refs + " 条预约记录（含已取消），不能改医生、日期或时段，"
                    + "请另建时段；号源总数仍可调整");
        }
        if (movesAttribution) {
            requireSchedulable(doctorId);
        } else {
            requireDoctor(doctorId);
        }
    }

    private boolean existsSlot(Long excludeId, ScheduleEditForm req) {
        return exists(Wrappers.<DoctorSchedule>lambdaQuery()
                .eq(DoctorSchedule::getDoctorId, req.doctorId())
                .eq(DoctorSchedule::getWorkDate, req.workDate())
                .eq(DoctorSchedule::getPeriod, req.period())
                .ne(DoctorSchedule::getId, excludeId));
    }

    private static boolean isSameSlot(DoctorSchedule cur, ScheduleEditForm req) {
        return Objects.equals(cur.getDoctorId(), req.doctorId())
                && Objects.equals(cur.getWorkDate(), req.workDate())
                && Objects.equals(cur.getPeriod(), req.period());
    }

    private static boolean isTimeChanged(DoctorSchedule cur, ScheduleEditForm req) {
        return !Objects.equals(cur.getStartTime(), req.startTime())
                || !Objects.equals(cur.getEndTime(), req.endTime());
    }

    @Transactional
    public ScheduleBatchSummaryVo batchCreate(ScheduleBatchForm req) {
        requireSchedulable(req.doctorId());
        validateBatchRequest(req);
        LocalDate startDate = Objects.requireNonNull(req.startDate());
        LocalDate endDate = Objects.requireNonNull(req.endDate());
        List<ScheduleBatchForm.PeriodTemplate> templates = Objects.requireNonNull(req.periods());
        Set<Integer> weekDays = Set.copyOf(Objects.requireNonNull(req.weekDays()));
        List<DoctorSchedule> pending = new ArrayList<>();
        int skipped = 0;
        for (LocalDate d : SchedulePolicy.expandBatchDates(startDate, endDate, weekDays, LocalDate.now())) {
            for (ScheduleBatchForm.PeriodTemplate t : templates) {
                if (exists(Wrappers.<DoctorSchedule>lambdaQuery()
                        .eq(DoctorSchedule::getDoctorId, req.doctorId())
                        .eq(DoctorSchedule::getWorkDate, d)
                        .eq(DoctorSchedule::getPeriod, t.period()))) {
                    skipped++;
                    continue;
                }
                pending.add(buildBatchSchedule(req, d, t));
            }
        }
        if (!pending.isEmpty()) {
            saveBatch(pending);
        }
        return new ScheduleBatchSummaryVo(pending.size(), skipped);
    }

    private void validateBatchRequest(ScheduleBatchForm req) {
        SchedulePolicy.assertBatchLimit(req.startDate(), req.endDate());
        List<ScheduleBatchForm.PeriodTemplate> templates = req.periods();
        List<Integer> weekDays = req.weekDays();
        if (templates == null || templates.isEmpty() || weekDays == null || weekDays.isEmpty()) {
            throw new BizException("请配置排班星期与时段");
        }
        Set<SchedulePeriod> periods = new HashSet<>();
        for (ScheduleBatchForm.PeriodTemplate t : templates) {
            SchedulePolicy.validateTimeRange(t.period(), t.startTime(), t.endTime());
            if (t.period() != null && !periods.add(t.period())) {
                throw new BizException("每个时段只能配置一次");
            }
        }
    }

    private DoctorSchedule buildBatchSchedule(ScheduleBatchForm req, LocalDate date,
                                                     ScheduleBatchForm.PeriodTemplate t) {
        DoctorSchedule s = new DoctorSchedule();
        s.setDoctorId(req.doctorId());
        s.setClinicId(requireDoctor(req.doctorId()).getClinicId());
        s.setWorkDate(date);
        s.setPeriod(t.period());
        s.setStartTime(t.startTime());
        s.setEndTime(t.endTime());
        int total = Objects.requireNonNull(
                req.overrideTotalNum() != null ? req.overrideTotalNum() : t.totalNum());
        s.setTotalNum(total);
        s.setRemainNum(total);
        s.setStatus(EnableStatus.ENABLED);
        VisitTimes.set(s, null, null, null, travelMinutes);
        return s;
    }

    @Transactional
    public void remove(Long id) {
        if (baseMapper.selectByIdForUpdate(id) == null) {
            throw BizException.notFound("排班");
        }
        long refs = referencedById(id);
        if (refs > 0) {
            throw new BizException("该时段已有 " + refs + " 条预约记录（含已取消），不能删除，请改为停诊保留历史");
        }
        removeById(id);
        events.publishEvent(new SlotChanged(id));
    }

    private long referencedById(Long scheduleId) {
        return appointmentMapper.selectCount(Wrappers.<Appointment>lambdaQuery()
                .eq(Appointment::getScheduleId, scheduleId));
    }

    @Transactional
    public void stopClinic(Long id) {
        require(id);
        boolean changed = update(Wrappers.<DoctorSchedule>lambdaUpdate()
                .set(DoctorSchedule::getStatus, EnableStatus.DISABLED)
                .eq(DoctorSchedule::getId, id));
        if (!changed) {
            throw BizException.notFound("排班");
        }
        events.publishEvent(new SlotChanged(id));
    }

    @Transactional
    public void resumeClinic(Long id) {
        DoctorSchedule s = require(id);
        if (s.getClinicCancelledAt() != null) {
            throw new BizException("已停诊的排班不能恢复放号，请另建排班");
        }
        requireSchedulable(s.getDoctorId());
        boolean changed = update(Wrappers.<DoctorSchedule>lambdaUpdate()
                .set(DoctorSchedule::getStatus, EnableStatus.ENABLED)
                .isNull(DoctorSchedule::getClinicCancelledAt)
                .eq(DoctorSchedule::getId, id));
        if (!changed) {
            throw BizException.notFound("排班");
        }
        events.publishEvent(new SlotChanged(id));
    }

    public DoctorSchedule require(Long id) {
        DoctorSchedule s = getById(id);
        if (s == null) {
            throw BizException.notFound("排班");
        }
        return s;
    }

    private Doctor requireDoctor(@Nullable Long doctorId) {
        if (doctorId == null) {
            throw BizException.notFound("医生");
        }
        Doctor d = doctorMapper.selectById(doctorId);
        if (d == null) {
            throw BizException.notFound("医生");
        }
        return d;
    }

    private void requireSchedulable(@Nullable Long doctorId) {
        if (requireDoctor(doctorId).getStatus() != EnableStatus.ENABLED) {
            throw new BizException("该医生处于停诊状态，请先在医生管理里恢复出诊再排班");
        }
        conditions.requireAccount(doctorId);
    }

    private void checkSlotSanity(@Nullable LocalDate workDate, @Nullable LocalTime start, @Nullable LocalTime end) {
        if (workDate == null) {
            throw new BizException("请选择排班日期");
        }
        checkDateNotPast(workDate);
        SchedulePolicy.validateTimeOrder(start, end);
    }

    private void checkDateNotPast(LocalDate workDate) {
        if (workDate.isBefore(LocalDate.now())) {
            throw new BizException("不能给过去的日期排班");
        }
    }

    private Map<Long, Long> refCounts(List<DoctorSchedule> rows) {
        List<Long> ids = rows.stream().map(DoctorSchedule::getId)
                .filter(Objects::nonNull).distinct().collect(Collectors.toList());
        if (ids.isEmpty()) {
            return Map.of();
        }
        return appointmentMapper.countRefsByScheduleIds(ids).stream()
                .collect(Collectors.toMap(
                        AppointmentMapper.ScheduleRefCount::scheduleId,
                        AppointmentMapper.ScheduleRefCount::refCount));
    }

    private Map<Long, Doctor> doctorsOf(List<DoctorSchedule> rows) {
        return BatchLookup.mapByIds(doctorMapper::selectBatchIds,
                BatchLookup.ids(rows, DoctorSchedule::getDoctorId), Doctor::getId);
    }

    private ScheduleVo toVo(DoctorSchedule s, Map<Long, Doctor> doctorDict,
                                    Map<Long, Department> deptDict, @Nullable Long refNum,
                                    Map<Long, BookingConditions.Terms> terms) {
        Doctor d = s.getDoctorId() == null ? null : doctorDict.get(s.getDoctorId());
        Department dept = d == null || d.getDepartmentId() == null ? null : deptDict.get(d.getDepartmentId());
        var times = VisitTimes.window(s);
        var site = s.getClinicId() == null ? null
                : terms.computeIfAbsent(s.getClinicId(), id -> conditions.load(id, false));
        return new ScheduleVo(
                Objects.requireNonNull(s.getId()),
                Objects.requireNonNull(s.getDoctorId()),
                Objects.requireNonNull(s.getWorkDate()),
                Objects.requireNonNull(s.getPeriod()),
                Objects.requireNonNull(s.getStartTime()),
                Objects.requireNonNull(s.getEndTime()),
                s.getTotalNum(),
                s.getRemainNum(),
                s.getLastQueueNo(),
                s.getStatus(),
                s.getCreateTime(),
                d == null ? null : d.getName(),
                d == null ? null : d.getTitle(),
                d == null ? null : d.getAvatar(),
                d == null ? null : d.getDepartmentId(),
                dept == null ? null : dept.getName(),
                d == null ? null : d.getConsultationFee(),
                d != null && d.getStatus() == EnableStatus.ENABLED,
                refNum, times.cutoff(), times.open(), times.deadline(), s.getClinicCancelledAt(),
                VisitTimes.now(), d == null || site == null ? null : BookingConditions.version(s, d, site),
                s.getClinicId(), site == null ? null : site.address()
        );
    }

    private Map<Long, Department> departmentsOf(Collection<Doctor> doctors) {
        return BatchLookup.mapByIds(departmentMapper::selectBatchIds,
                BatchLookup.ids(doctors, Doctor::getDepartmentId), Department::getId);
    }
}
