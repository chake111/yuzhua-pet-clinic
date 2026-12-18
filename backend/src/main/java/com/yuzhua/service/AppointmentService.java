package com.yuzhua.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.spring.service.impl.ServiceImpl;
import com.yuzhua.common.BizException;
import com.yuzhua.common.BatchLookup;
import com.yuzhua.consult.ws.SlotChanged;
import com.yuzhua.domain.policy.VisitWindow;
import com.yuzhua.common.PageResult;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.CancelSource;
import com.yuzhua.domain.enums.ConsultType;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.domain.enums.PayStatus;
import com.yuzhua.props.AppProperties;
import com.yuzhua.domain.policy.AppointmentPolicy;
import com.yuzhua.domain.policy.SchedulePolicy;
import com.yuzhua.dto.AppointmentForm;
import com.yuzhua.dto.AppointmentQuery;
import com.yuzhua.dto.PageQuery;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.Department;
import com.yuzhua.entity.Doctor;
import com.yuzhua.entity.DoctorSchedule;
import com.yuzhua.entity.MedicalRecord;
import com.yuzhua.entity.Pet;
import com.yuzhua.entity.SysUser;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.mapper.DepartmentMapper;
import com.yuzhua.mapper.DoctorMapper;
import com.yuzhua.mapper.DoctorScheduleMapper;
import com.yuzhua.mapper.MedicalRecordMapper;
import com.yuzhua.mapper.PetMapper;
import com.yuzhua.mapper.SysUserMapper;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.vo.AppointmentVo;
import com.yuzhua.vo.PetDisplayVo;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ThreadLocalRandom;

@Slf4j
@Service
@RequiredArgsConstructor
public class AppointmentService extends ServiceImpl<AppointmentMapper, Appointment> {

    private static final DateTimeFormatter NO_STAMP = DateTimeFormatter.ofPattern("yyyyMMddHHmmssSSS");

    private static final long IDEM_RETRY_DELAY_MS = 20L;
    private static final int ORDER_NO_RANDOM_BOUND = 100_000_000;

    private final PetService petService;
    private final PetMapper petMapper;
    private final DoctorMapper doctorMapper;
    private final DepartmentMapper departmentMapper;
    private final DoctorScheduleMapper scheduleMapper;
    private final SysUserMapper sysUserMapper;
    private final MedicalRecordMapper recordMapper;
    private final AppProperties props;
    private final PlatformTransactionManager txManager;
    private final FileStorageService fileStorage;
    private final ApplicationEventPublisher events;
    private final AppointmentLedger ledger;
    private final BookingConditions conditions;
    private final ConsultReferralService referrals;
    private final ClinicalGrantService grants;
    private final CheckoutChannel checkoutChannel;
    @Value("${yuzhua.payment.enabled:false}")
    private boolean paymentEnabled;

    public AppointmentVo create(AppointmentForm req) {
        return create(req, null);
    }

    public AppointmentVo create(AppointmentForm req, @Nullable String idemKey) {
        String key = AppointmentPolicy.validateIdempotencyKey(idemKey);
        Long userId = key == null ? null : UserContext.requireId();
        if (key != null && userId != null) {
            Appointment existing = baseMapper.selectByUserAndIdemKey(userId, key);
            if (existing != null) {
                return replayOf(existing, req);
            }
        }

        TransactionTemplate tx = new TransactionTemplate(txManager);
        tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        try {
            return Objects.requireNonNull(tx.execute(status -> doCreate(req, key, userId)));
        } catch (DuplicateKeyException e) {
            if (key == null || userId == null) {
                throw e;
            }
            Appointment existing = readIdemRowWithRetry(userId, key);
            if (existing == null) {
                throw e;
            }
            log.warn("下单唯一键冲突命中幂等键，回读原单：user={} key={} appointment={}",
                    userId, key, existing.getId());
            return replayOf(existing, req);
        } catch (BizException e) {
            if (key != null && userId != null) {
                Appointment existing = readIdemRowWithRetry(userId, key);
                if (existing != null) {
                    log.warn("下单校验失败但同键原单已存在，按幂等返回原单：user={} key={} appointment={}",
                            userId, key, existing.getId());
                    return replayOf(existing, req);
                }
            }
            throw e;
        }
    }

    private AppointmentVo doCreate(AppointmentForm req, @Nullable String key, @Nullable Long userId) {
        DoctorSchedule sch = req.scheduleId() == null ? null : scheduleMapper.selectByIdForUpdate(req.scheduleId());
        if (key != null && userId != null) {
            Appointment existing = baseMapper.selectByUserAndIdemKey(userId, key);
            if (existing != null) {
                return replayOf(existing, req);
            }
        }

        if (req.petId() == null) {
            throw BizException.notFound("宠物档案");
        }
        Pet pet = petService.requireOwned(req.petId());
        Doctor doctor = validateCreateTarget(req, sch, pet);
        DoctorSchedule validSch = Objects.requireNonNull(sch);
        Long schId = Objects.requireNonNull(validSch.getId());
        Appointment a = buildNewAppointment(req, key, pet, doctor, validSch);
        conditions.verify(req, validSch, doctor, a);
        if (scheduleMapper.tryOccupy(schId) == 0) {
            throw new BizException("该时段号源已约满，请换个时间");
        }
        Integer queueNo = scheduleMapper.selectLastQueueNoForUpdate(schId);
        if (queueNo == null) {
            throw new BizException("号源状态异常，请稍后重试");
        }
        a.setQueueNo(queueNo);
        save(a);
        BookingCoordination.created();
        if (Boolean.TRUE.equals(req.shareHistory())) {
            grants.grant(a);
        }
        referrals.bind(req.referralId(), req.shareSummary(), a);
        fileStorage.bind(a.getImages(), "BOOKING", a.getId(), a.getClinicId());
        if (paymentEnabled) {
            ledger.emit(a, "EXPIRE", String.valueOf(a.getId()), Objects.requireNonNull(a.getExpiresAt()));
        }
        events.publishEvent(new SlotChanged(schId));
        return detailOf(a, false);
    }

    private Doctor validateCreateTarget(AppointmentForm req, @Nullable DoctorSchedule sch, Pet pet) {
        Doctor doctor = req.doctorId() == null ? null : doctorMapper.selectByIdForUpdate(req.doctorId());
        if (doctor == null) {
            throw BizException.notFound("医生");
        }
        if (doctor.getStatus() != EnableStatus.ENABLED) {
            throw new BizException("该医生已停诊，请改约其他医生");
        }
        if (req.symptom() == null || req.symptom().isBlank()) {
            throw new BizException("请描述症状");
        }
        if (sch == null) {
            throw BizException.notFound("排班时段");
        }
        if (!Objects.equals(sch.getDoctorId(), req.doctorId())) {
            throw new BizException("所选时段不属于该医生");
        }
        if (sch.getStatus() != EnableStatus.ENABLED) {
            throw new BizException("该时段已停诊，请换个时间");
        }
        requireNotPast(sch);
        if (count(Wrappers.<Appointment>lambdaQuery()
                .eq(Appointment::getPetId, pet.getId())
                .eq(Appointment::getScheduleId, sch.getId())
                .ne(Appointment::getStatus, AppointmentStatus.CANCELLED)) > 0) {
            throw new BizException("该宠物已预约此时段，请在我的预约中查看");
        }
        return doctor;
    }

    private Appointment buildNewAppointment(AppointmentForm req, @Nullable String key, Pet pet,
                                            Doctor doctor, DoctorSchedule sch) {
        Appointment a = new Appointment();
        a.setOrderNo(nextOrderNo());
        a.setIdemKey(key);
        a.setUserId(pet.getUserId());
        a.setPetId(pet.getId());
        a.setPetNameSnapshot(pet.getName());
        a.setDoctorId(doctor.getId());
        a.setDepartmentId(doctor.getDepartmentId());
        a.setConsultType(ConsultType.VISIT);
        a.setScheduleId(sch.getId());
        a.setWorkspaceId(sch.getWorkspaceId());
        a.setClinicId(sch.getClinicId());
        a.setServiceItemId(req.serviceItemId());
        var times = VisitTimes.window(sch);
        a.setBookingCutoff(times.cutoff());
        a.setCheckinOpenAt(times.open());
        a.setCheckinDeadline(times.deadline());
        a.setPaymentState("UNPAID");
        a.setExpiresAt(currentTime().plusMinutes(props.getPayTimeoutMinutes()).withNano(0));
        a.setAppointmentDate(sch.getWorkDate());
        a.setPeriod(sch.getPeriod());
        a.setStartTime(sch.getStartTime());
        a.setEndTime(sch.getEndTime());
        a.setSymptom(Objects.requireNonNull(req.symptom()).trim());
        fileStorage.validateUploadUrls(req.images());
        a.setImages(blankToNull(req.images()));
        DoctorService.requireFee(doctor.getConsultationFee());
        a.setAmount(doctor.getConsultationFee());
        a.setPayStatus(PayStatus.UNPAID);
        a.setStatus(AppointmentStatus.PENDING);
        a.setIsReviewed(0);
        return a;
    }

    @Transactional
    public AppointmentVo pay(Long id) {
        if (paymentEnabled) {
            throw new BizException("请使用支付收银台");
        }
        Appointment a = lockOwned(id);
        AppointmentPolicy.assertCanPay(a.getStatus());
        if (a.getPayStatus() == PayStatus.PAID) {
            return detailOf(a, false);
        }
        LocalDateTime now = currentTime();
        if (expired(a, now)) {
            throw new BizException("订单已超过 " + props.getPayTimeoutMinutes() + " 分钟未支付，请重新预约");
        }
        requireActiveDoctor(a);
        if (baseMapper.update(null, Wrappers.<Appointment>lambdaUpdate()
                .set(Appointment::getPayStatus, PayStatus.PAID)
                .set(Appointment::getPayTime, now)
                .set(Appointment::getPayType, "MOCK")
                .set(Appointment::getPaymentState, "LEGACY_MOCK")
                .eq(Appointment::getId, id)
                .eq(Appointment::getStatus, AppointmentStatus.PENDING)
                .eq(Appointment::getPayStatus, PayStatus.UNPAID)) == 0) {
            throw new BizException("订单状态已变化，请刷新后重试");
        }
        a.setPayStatus(PayStatus.PAID);
        a.setPayTime(now);
        a.setPayType("MOCK");
        a.setPaymentState("LEGACY_MOCK");
        return detailOf(a, false);
    }

    @Transactional(noRollbackFor = VisitOverdueException.class)
    public void cancelByUser(Long id, @Nullable String reason) {
        cancelLocked(lockOwned(id), blankToNull(reason), CancelSource.USER);
    }

    @Transactional(noRollbackFor = VisitOverdueException.class)
    public void cancelByStaff(Long id, @Nullable String reason) {
        Appointment a = lockForUpdate(id);
        requireStaffMayTouch(a);
        cancelLocked(a, blankToNull(reason),
                UserContext.require().isDoctor() ? CancelSource.DOCTOR : CancelSource.ADMIN);
    }

    void cancelLocked(Appointment a, @Nullable String reason, CancelSource by) {
        if (by == CancelSource.USER) {
            requireVisitNotOverdue(a);
        }
        AppointmentPolicy.assertCanCancel(a.getStatus());
        if (ClinicCancellationService.needsHandover(a) && ledger.clinicUnableToServe(a)) {
            throw new BizException("请由前台在停诊处理中完成交接后取消");
        }
        applyCancellation(a, reason, by, AppointmentStatus.PENDING);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void followUp(Long id, String note, boolean cancel) {
        if (!UserContext.require().isAdmin()) throw BizException.forbidden("仅院方管理员可处理停诊");
        Appointment a = lockForUpdate(id);
        var status = a.getStatus();
        if ((status != AppointmentStatus.PENDING && status != AppointmentStatus.ACCEPTED)
                || !ledger.clinicUnableToServe(a)) {
            throw new BizException("该单已处理或已恢复接诊，请刷新");
        }
        if (cancel) {
            if (ClinicCancellationService.needsHandover(a) && !ledger.contactRecorded(a)) {
                throw new BizException("请先登记本次停诊的联系结果和交接事项");
            }
            applyCancellation(a, note.strip(), CancelSource.CLINIC, status);
        } else {
            ledger.action(a, "CLINIC_CONTACT", note.strip(), null);
        }
    }

    private void applyCancellation(Appointment a, @Nullable String reason, CancelSource by, AppointmentStatus expected) {
        boolean paid = a.getPayStatus() == PayStatus.PAID;
        String payNo = a.getSettledPayNo();
        String refundNo = paid && payNo != null
                ? ledger.refund(a, payNo, Objects.requireNonNullElse(reason, "取消预约")) : null;
        if (baseMapper.update(null, Wrappers.<Appointment>lambdaUpdate()
                .set(Appointment::getStatus, AppointmentStatus.CANCELLED)
                .set(Appointment::getCancelReason, reason)
                .set(Appointment::getCancelBy, by)
                .set(Appointment::getCancelTime, currentTime())
                .set(Appointment::getPaymentState, "CLOSED")
                .set(paid, Appointment::getRefundStatus, refundNo != null ? "PENDING" : "LEGACY_MOCK")
                .set(paid && refundNo == null, Appointment::getPayStatus, PayStatus.REFUNDED)
                .eq(Appointment::getId, a.getId())
                .eq(Appointment::getStatus, expected)) == 0) {
            throw new BizException("该预约已取消");
        }
        if (a.getScheduleId() != null) {
            scheduleMapper.release(a.getScheduleId());
            events.publishEvent(new SlotChanged(a.getScheduleId()));
        }
        ledger.action(a, "CANCEL_" + by.name(), reason, refundNo);
    }

    @Transactional(noRollbackFor = VisitOverdueException.class)
    public void accept(Long id) {
        Appointment a = lockForUpdate(id);
        requireDoctorMayTouch(a);
        requireVisitNotOverdue(a);
        AppointmentPolicy.assertCanAccept(a.getStatus(), a.getPayStatus());
        if (a.getCheckedInAt() == null) {
            throw new BizException("请先为患者报到");
        }
        requireActiveDoctor(a);
        if (baseMapper.update(null, Wrappers.<Appointment>lambdaUpdate()
                .set(Appointment::getStatus, AppointmentStatus.ACCEPTED)
                .set(Appointment::getAcceptTime, currentTime())
                .eq(Appointment::getId, id)
                .eq(Appointment::getStatus, AppointmentStatus.PENDING)) == 0) {
            throw new BizException("该预约状态已变化，请刷新后重试");
        }
    }

    @Transactional
    public void finish(Long id) {
        Appointment a = lockForUpdate(id);
        requireDoctorMayTouch(a);
        AppointmentPolicy.assertCanFinish(a.getStatus());
        if (baseMapper.update(null, Wrappers.<Appointment>lambdaUpdate()
                .set(Appointment::getStatus, AppointmentStatus.FINISHED)
                .set(Appointment::getFinishTime, currentTime())
                .eq(Appointment::getId, id)
                .eq(Appointment::getStatus, AppointmentStatus.ACCEPTED)) == 0) {
            throw new BizException("该预约状态已变化，请刷新后重试");
        }
        Long doctorId = a.getDoctorId();
        if (doctorId != null) {
            doctorMapper.incrementAppointmentCount(doctorId);
        }
    }

    public PageResult<AppointmentVo> pageMine(@Nullable AppointmentStatus status, PageQuery q) {
        return pageMine(status, q, null);
    }

    public PageResult<AppointmentVo> pageMine(@Nullable AppointmentStatus status, PageQuery q, @Nullable Long petId) {
        return pageMine(status, q, petId, false);
    }

    public PageResult<AppointmentVo> pageMine(@Nullable AppointmentStatus status, PageQuery q,
                                             @Nullable Long petId, boolean clinicChanges) {
        LambdaQueryWrapper<Appointment> qw = Wrappers.<Appointment>lambdaQuery()
                .eq(Appointment::getUserId, UserContext.requireId())
                .eq(petId != null, Appointment::getPetId, petId)
                .eq(status != null, Appointment::getStatus, status)
                .in(clinicChanges, Appointment::getCancelBy, CancelSource.CLINIC, CancelSource.ADMIN, CancelSource.DOCTOR)
                .isNotNull(clinicChanges, Appointment::getCancelTime)
                .orderByDesc(clinicChanges, Appointment::getCancelTime)
                .orderByDesc(!clinicChanges, Appointment::getCreateTime)
                .orderByDesc(Appointment::getId);
        return voPage(page(new Page<>(q.getPageNum(), q.getPageSize()), qw), false);
    }

    public List<AppointmentVo> listByUserForAdmin(Long userId, int limit) {
        List<Appointment> rows = list(Wrappers.<Appointment>lambdaQuery()
                .eq(Appointment::getUserId, userId)
                .orderByDesc(Appointment::getCreateTime)
                .last("LIMIT " + Math.max(1, Math.min(limit, 100))));
        return buildVos(rows, true);
    }

    public PageResult<AppointmentVo> pageForStaff(AppointmentQuery q) {
        LoginUser u = UserContext.require();
        Long doctorId = u.isDoctor() ? UserContext.requireDoctorId() : q.getDoctorId();
        LocalDate start = q.getDay() != null ? q.getDay() : q.getStart();
        LocalDate end = q.getDay() != null ? q.getDay() : q.getEnd();
        LambdaQueryWrapper<Appointment> qw = Wrappers.<Appointment>lambdaQuery()
                .eq(doctorId != null, Appointment::getDoctorId, doctorId)
                .eq(q.getUserId() != null, Appointment::getUserId, q.getUserId())
                .eq(q.getStatus() != null, Appointment::getStatus, q.getStatus())
                .eq(q.getPayStatus() != null, Appointment::getPayStatus, q.getPayStatus())
                .ge(start != null, Appointment::getAppointmentDate, start)
                .le(end != null, Appointment::getAppointmentDate, end)
                .orderByDesc(Appointment::getAppointmentDate)
                .orderByAsc(Appointment::getPeriod)
                .orderByAsc(Appointment::getQueueNo);
        String keyword = q.getKeyword();
        if (keyword != null && !keyword.isBlank()) {
            String term = "%" + keyword.trim() + "%";
            qw.and(w -> w.like(Appointment::getOrderNo, keyword.trim())
                    .or().apply("pet_id IN (SELECT id FROM pet WHERE name LIKE {0})", term)
                    .or().apply("user_id IN (SELECT id FROM sys_user WHERE deleted = 0 AND (nickname LIKE {0} OR phone LIKE {0}))", term));
        }
        return voPage(page(new Page<>(q.getPageNum(), q.getPageSize()), qw), true);
    }

    public AppointmentVo detail(Long id) {
        Appointment a = requireExists(id);
        LoginUser u = UserContext.require();
        if (u.isClient()) {
            if (!Objects.equals(a.getUserId(), u.getId())) {
                throw BizException.notFound("预约记录");
            }
            return detailOf(a, false);
        }
        if (u.isDoctor() && !Objects.equals(a.getDoctorId(), u.getDoctorId())) {
            throw BizException.forbidden("只能查看自己接诊的单子");
        }
        return detailOf(a, true);
    }

    public Appointment requireMine(Long id) {
        Appointment a = requireExists(id);
        if (!Objects.equals(a.getUserId(), UserContext.requireId())) {
            throw BizException.notFound("预约记录");
        }
        return a;
    }

    public Appointment requireExists(Long id) {
        Appointment a = getById(id);
        if (a == null) {
            throw BizException.notFound("预约记录");
        }
        return a;
    }

    private Appointment lockForUpdate(Long id) {
        Appointment a = baseMapper.selectByIdForUpdate(id);
        if (a == null) {
            throw BizException.notFound("预约记录");
        }
        return a;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public Appointment lockForWrite(Long id) {
        return lockForUpdate(id);
    }

    private Appointment lockOwned(Long id) {
        Appointment a = lockForUpdate(id);
        if (!Objects.equals(a.getUserId(), UserContext.requireId())) {
            throw BizException.notFound("预约记录");
        }
        return a;
    }

    public void markReviewed(Long appointmentId) {
        update(Wrappers.<Appointment>lambdaUpdate()
                .set(Appointment::getIsReviewed, 1)
                .eq(Appointment::getId, appointmentId));
    }

    public List<Long> unpaidOverdueIds() {
        return baseMapper.selectUnpaidOverdueIds(
                currentTime().minusMinutes(props.getPayTimeoutMinutes()));
    }

    @Transactional
    public boolean expireOne(Long id) {
        Appointment a = baseMapper.selectByIdForUpdate(id);
        if (a == null || a.getStatus() != AppointmentStatus.PENDING
                || a.getPayStatus() != PayStatus.UNPAID) {
            return false;
        }
        LocalDateTime now = currentTime();
        if (!expired(a, now)) {
            return false;
        }
        if (a.getExpiresAt() != null && now.isBefore(a.getExpiresAt().plusMinutes(VisitWindow.VERIFICATION_MINUTES))
                && ledger.holdForVerification(a, now)) {
            return false;
        }
        cancelLocked(a, "超过 " + props.getPayTimeoutMinutes() + " 分钟未支付，系统自动取消", CancelSource.SYSTEM);
        return true;
    }

    public List<Long> staleVisitIds() {
        return baseMapper.selectStaleVisitIds();
    }

    @Transactional
    public boolean markMissedOne(Long id) {
        Appointment a = baseMapper.selectByIdForUpdate(id);
        if (a == null || !dueForMissed(a)) {
            return false;
        }
        if (ledger.clinicUnableToServe(a)) {
            cancelLocked(a, "院方停诊：门诊无法履约，请改约其他医生", CancelSource.CLINIC);
            return false;
        }
        return baseMapper.update(null, Wrappers.<Appointment>lambdaUpdate()
                .set(Appointment::getStatus, AppointmentStatus.MISSED)
                .eq(Appointment::getId, id)
                .eq(Appointment::getStatus, AppointmentStatus.PENDING)
                .eq(Appointment::getPayStatus, PayStatus.PAID)) > 0;
    }

    private AppointmentVo replayOf(Appointment existing, AppointmentForm req) {
        if (!Objects.equals(existing.getUserId(), UserContext.requireId())) {
            throw BizException.notFound("预约记录");
        }
        if (!Objects.equals(existing.getPetId(), req.petId())
                || !Objects.equals(existing.getScheduleId(), req.scheduleId())) {
            log.warn("幂等键重放参数不一致，返回原单：appointment={} 首次 pet={} schedule={} 本次 pet={} schedule={}",
                    existing.getId(), existing.getPetId(), existing.getScheduleId(),
                    req.petId(), req.scheduleId());
        }
        return detailOf(existing, false);
    }

    private @Nullable Appointment readIdemRowWithRetry(Long userId, String key) {
        Appointment existing = baseMapper.selectByUserAndIdemKey(userId, key);
        for (int attempt = 0; existing == null && attempt < 2; attempt++) {
            try {
                Thread.sleep(IDEM_RETRY_DELAY_MS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
            existing = baseMapper.selectByUserAndIdemKey(userId, key);
        }
        return existing;
    }

    public static class VisitOverdueException extends BizException {
        public VisitOverdueException(String reason) { super(reason); }
    }


    private boolean dueForMissed(Appointment a) {
        if (a.getCheckedInAt() != null || "VERIFYING".equals(a.getPaymentState())
                || a.getStatus() != AppointmentStatus.PENDING || a.getPayStatus() != PayStatus.PAID) {
            return false;
        }
        if (a.getCheckinDeadline() != null) {
            return !currentTime().isBefore(a.getCheckinDeadline());
        }
        return AppointmentPolicy.isVisitOverdue(a.getStatus(), a.getPayStatus(), a.getAppointmentDate(), currentTime().toLocalDate());
    }

    private void requireVisitNotOverdue(Appointment a) {
        if (dueForMissed(a)) {
            boolean missed = a.getId() != null && markMissedOne(a.getId());
            throw new VisitOverdueException(missed ? "预约已过报到截止时间，已标记未到诊" : "院方无法履约，已取消预约");
        }
    }

    private void requireDoctorMayTouch(Appointment a) {
        LoginUser u = UserContext.require();
        if (!u.isDoctor()) {
            throw BizException.forbidden("接诊与结束就诊仅限医生账号，管理员不能代为操作");
        }
        requireStaffMayTouch(a);
    }

    private void requireStaffMayTouch(Appointment a) {
        LoginUser u = UserContext.require();
        if (!u.isAdmin() && (!u.isDoctor() || !Objects.equals(a.getDoctorId(), UserContext.requireDoctorId()))) {
            throw BizException.forbidden("只能处理自己的接诊单");
        }
    }

    private void requireNotPast(DoctorSchedule sch) {
        LocalDate workDate = sch.getWorkDate();
        LocalTime endTime = sch.getEndTime();
        if (workDate == null || endTime == null) {
            throw new BizException("排班时段数据异常");
        }
        LocalDateTime now = currentTime();
        LocalDate today = now.toLocalDate();
        if (workDate.isBefore(today)) {
            throw new BizException("该时段已过期");
        }
        if (!SchedulePolicy.isSlotBookable(workDate, endTime, today, now.toLocalTime())) {
            throw new BizException("该时段的门诊已经结束，请改约其他时间");
        }
        if (sch.getClinicCancelledAt() != null || !VisitTimes.window(sch).bookable(now)) {
            throw new BizException("该时段已截止预约，请改约其他时间");
        }
    }


    private LocalDateTime currentTime() {
        return ledger.now();
    }

    private boolean expired(Appointment a, LocalDateTime now) {
        return a.getExpiresAt() == null
                ? AppointmentPolicy.isPayExpired(a.getCreateTime(), now, props.getPayTimeoutMinutes())
                : !now.isBefore(a.getExpiresAt());
    }

    private void requireActiveDoctor(Appointment a) {
        if (ledger.clinicUnableToServe(a)) {
            throw new BizException("门诊无法履约，请联系院方或改约其他医生");
        }
    }

    @Transactional
    public void checkIn(Long id) {
        Appointment a = lockForUpdate(id);
        requireStaffMayTouch(a);
        AppointmentPolicy.assertCanAccept(a.getStatus(), a.getPayStatus());
        if (a.getCheckedInAt() != null) {
            return;
        }
        LocalDateTime now = currentTime();
        requireActiveDoctor(a);
        VisitWindow.requireOpen(a.getCheckinOpenAt(), a.getCheckinDeadline(), now);
        if (baseMapper.update(null, Wrappers.<Appointment>lambdaUpdate()
                .set(Appointment::getCheckedInAt, now)
                .eq(Appointment::getId, id)
                .isNull(Appointment::getCheckedInAt)
                .eq(Appointment::getStatus, AppointmentStatus.PENDING)
                .eq(Appointment::getPayStatus, PayStatus.PAID)) == 0) {
            throw new BizException("预约状态已变化，请刷新后重试");
        }
        ledger.action(a, "CHECK_IN", null, null);
    }

    private String nextOrderNo() {
        return "PC" + LocalDateTime.now().format(NO_STAMP)
                + String.format(Locale.ROOT, "%08d", ThreadLocalRandom.current().nextInt(ORDER_NO_RANDOM_BOUND));
    }

    private AppointmentVo detailOf(Appointment a, boolean withPatient) {
        return buildVos(List.of(a), withPatient).get(0);
    }

    private PageResult<AppointmentVo> voPage(Page<Appointment> page, boolean withPatient) {
        return PageResult.of(page, buildVos(page.getRecords(), withPatient));
    }

    private List<AppointmentVo> buildVos(List<Appointment> rows, boolean withPatient) {
        if (rows.isEmpty()) {
            return List.of();
        }
        VoLookup lookup = loadVoLookup(rows, withPatient);
        List<AppointmentVo> out = new ArrayList<>(rows.size());
        for (Appointment a : rows) {
            out.add(toVo(a, lookup, withPatient));
        }
        return out;
    }

    private VoLookup loadVoLookup(List<Appointment> rows, boolean withPatient) {
        Map<Long, PetDisplayVo> pets = BatchLookup.mapByIds(petMapper::selectHistoryDisplay,
                BatchLookup.ids(rows, Appointment::getPetId), PetDisplayVo::id);
        Map<Long, Doctor> doctors = BatchLookup.mapByIds(doctorMapper::selectBatchIds,
                BatchLookup.ids(rows, Appointment::getDoctorId), Doctor::getId);
        Set<Long> deptIds = new HashSet<>(BatchLookup.ids(doctors.values(), Doctor::getDepartmentId));
        deptIds.addAll(BatchLookup.ids(rows, Appointment::getDepartmentId));
        Map<Long, Department> depts = BatchLookup.mapByIds(departmentMapper::selectBatchIds,
                deptIds, Department::getId);
        Map<Long, SysUser> users = withPatient
                ? BatchLookup.mapByIds(sysUserMapper::selectBatchIds,
                BatchLookup.ids(rows, Appointment::getUserId), SysUser::getId)
                : Map.of();
        Set<Long> orderIds = BatchLookup.ids(rows, Appointment::getId);
        Map<Long, Long> recordIds = new HashMap<>();
        recordMapper.selectList(Wrappers.<MedicalRecord>lambdaQuery()
                        .in(MedicalRecord::getAppointmentId, orderIds))
                .forEach(r -> {
                    if (r.getAppointmentId() != null && r.getId() != null) {
                        recordIds.putIfAbsent(r.getAppointmentId(), r.getId());
                    }
                });
        var sites = BatchLookup.mapByIds(baseMapper::visitSites, orderIds, AppointmentMapper.VisitSite::appointmentId);
        return new VoLookup(pets, doctors, depts, users, recordIds, sites);
    }

    private static @Nullable String nameAtBooking(Appointment order, @Nullable PetDisplayVo pet) {
        if (order.getPetNameSnapshot() != null) {
            return order.getPetNameSnapshot();
        }
        return pet == null ? null : pet.name();
    }

    private static @Nullable String clinicalText(@Nullable String value) {
        return UserContext.isClinicAdmin() ? null : value;
    }

    private AppointmentVo toVo(Appointment a, VoLookup lookup, boolean withPatient) {
        LocalDateTime payDeadline = a.getCreateTime() == null
                ? null
                : a.getCreateTime().plusMinutes(props.getPayTimeoutMinutes());
        PetDisplayVo pet = lookup.pets().get(a.getPetId());
        Doctor d = lookup.doctors().get(a.getDoctorId());
        Department dept = lookup.depts().get(a.getDepartmentId());
        SysUser u = withPatient ? lookup.users().get(a.getUserId()) : null;
        long id = Objects.requireNonNull(a.getId());
        var site = lookup.sites().getOrDefault(id, new AppointmentMapper.VisitSite(id, null, null, null, null, false));
        return new AppointmentVo(
                id,
                Objects.requireNonNull(a.getOrderNo()),
                Objects.requireNonNull(a.getUserId()),
                Objects.requireNonNull(a.getPetId()),
                Objects.requireNonNull(a.getDoctorId()),
                Objects.requireNonNull(a.getDepartmentId()),
                a.getScheduleId(),
                a.getConsultType(),
                Objects.requireNonNull(a.getAppointmentDate()),
                a.getPeriod(),
                a.getStartTime(),
                a.getEndTime(),
                a.getQueueNo(),
                clinicalText(a.getSymptom()),
                clinicalText(a.getImages()),
                a.getAmount(),
                a.getPayStatus(),
                a.getPayTime(),
                a.getPayType(),
                a.getStatus(),
                a.getAcceptTime(),
                a.getFinishTime(),
                a.getCancelReason(),
                a.getCancelTime(),
                a.getCancelBy(),
                a.getIsReviewed(),
                a.getCreateTime(),
                nameAtBooking(a, pet),
                pet == null ? null : pet.species(),
                pet == null ? null : pet.breed(),
                pet == null ? null : clinicalText(pet.avatar()),
                d == null ? null : d.getName(),
                d == null ? null : d.getTitle(),
                d == null ? null : d.getAvatar(),
                dept == null ? null : dept.getName(),
                a.getExpiresAt() == null ? payDeadline : a.getExpiresAt(),
                UserContext.isClinicAdmin() ? null : lookup.recordIds().get(a.getId()),
                u == null ? null : u.getNickname(),
                u == null ? null : u.getPhone(),
                a.getBookingCutoff(), a.getCheckinOpenAt(), a.getCheckinDeadline(), a.getCheckedInAt(),
                a.getCheckedInAt() == null ? "NOT_CHECKED_IN" : "CHECKED_IN",
                a.getRefundStatus(), a.getPaymentState(), paymentEnabled, a.getServiceItemId(), VisitTimes.now(),
                checkoutChannel.forOrder(paymentEnabled), a.getClinicId(), site.name(),
                a.getAddressSnapshot(), site.address(), site.phone(),
                site.serviceName(), site.handoverPending()
        );
    }

    private record VoLookup(
            Map<Long, PetDisplayVo> pets,
            Map<Long, Doctor> doctors,
            Map<Long, Department> depts,
            Map<Long, SysUser> users,
            Map<Long, Long> recordIds,
            Map<Long, AppointmentMapper.VisitSite> sites) {
    }

    private static @Nullable String blankToNull(@Nullable String s) {
        return s == null || s.isBlank() ? null : s;
    }
}
