package com.yuzhua.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.AbstractWrapper;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.CancelSource;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.domain.enums.PayStatus;
import com.yuzhua.domain.enums.SchedulePeriod;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.dto.AppointmentForm;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.ConsultSession;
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
import com.yuzhua.props.AppProperties;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.support.PbtSupport;
import com.yuzhua.support.PbtSupport.Trial;
import com.yuzhua.vo.AppointmentVo;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.jspecify.annotations.NullMarked;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.SplittableRandom;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

@NullMarked
class AppointmentStatePropertyTest {

    private static final long OWNER_ID = 100L;
    private static final long OTHER_USER_ID = 101L;
    private static final long DOCTOR_ID = 20L;
    private static final long OTHER_DOCTOR_ID = 21L;
    private static final long DEPT_ID = 3L;
    private static final long SCHEDULE_ID = 50L;
    private static final long ADMIN_ID = 901L;
    private static final long DOCTOR_USER_ID = 900L;
    private static final int PAY_TIMEOUT_MINUTES = 30;
    private static final int MAX_CAPACITY = 10;
    private static final int STATE_STEPS = 15;
    private static final int LIFECYCLE_STEPS = 30;
    private static final int EXTRA_PETS = 4;
    private static final int OP_COUNT = 7;
    private static final int LIFECYCLE_OP_COUNT = 8;
    private static final int START_HOUR = 9;
    private static final int END_HOUR = 23;
    private static final int LAST_MINUTE = 59;
    private static final int FEE_VALUE = 50;
    private static final int EXPIRED_MINUTES_OFFSET = 35;

    private static final Set<AppointmentStatus> TERMINAL_STATES = EnumSet.of(
            AppointmentStatus.FINISHED,
            AppointmentStatus.CANCELLED,
            AppointmentStatus.MISSED);

    private static final Pattern SQL_PAIR = Pattern.compile(
            "([a-z_]+)\\s*=\\s*#\\{ew\\.paramNameValuePairs\\.(MPGENVAL\\d+)\\}");

    private record StatePair(AppointmentStatus status, PayStatus payStatus) {
    }

    private static final Map<StatePair, Set<StatePair>> ALLOWED_NEXT = Map.of(
            new StatePair(AppointmentStatus.PENDING, PayStatus.UNPAID), Set.of(
                    new StatePair(AppointmentStatus.PENDING, PayStatus.PAID),
                    new StatePair(AppointmentStatus.CANCELLED, PayStatus.UNPAID)),
            new StatePair(AppointmentStatus.PENDING, PayStatus.PAID), Set.of(
                    new StatePair(AppointmentStatus.ACCEPTED, PayStatus.PAID),
                    new StatePair(AppointmentStatus.CANCELLED, PayStatus.REFUNDED),
                    new StatePair(AppointmentStatus.MISSED, PayStatus.PAID)),
            new StatePair(AppointmentStatus.ACCEPTED, PayStatus.PAID), Set.of(
                    new StatePair(AppointmentStatus.FINISHED, PayStatus.PAID)),
            new StatePair(AppointmentStatus.FINISHED, PayStatus.PAID), Set.of(),
            new StatePair(AppointmentStatus.CANCELLED, PayStatus.UNPAID), Set.of(),
            new StatePair(AppointmentStatus.CANCELLED, PayStatus.REFUNDED), Set.of(),
            new StatePair(AppointmentStatus.MISSED, PayStatus.PAID), Set.of());

    @BeforeAll
    static void initTableInfo() {
        MybatisConfiguration configuration = new MybatisConfiguration();
        for (Class<?> type : List.of(Appointment.class, DoctorSchedule.class, Doctor.class,
                Department.class, SysUser.class, ConsultSession.class, MedicalRecord.class, Pet.class)) {
            TableInfoHelper.initTableInfo(new MapperBuilderAssistant(configuration, "test"), type);
        }
    }

    static Stream<Trial> trials() {
        return PbtSupport.trials();
    }

    @ParameterizedTest
    @MethodSource("trials")
    void stateTransitionWhitelistClosureAndTerminalIrreversibility(Trial trial) {
        try {
            SplittableRandom rng = trial.random();
            AppointmentHarness harness = new AppointmentHarness(PbtSupport.intRange(rng, 1, MAX_CAPACITY));
            Long appointmentId = createInitialAppointment(harness, 1L, rng.nextBoolean(), rng.nextBoolean());
            for (int step = 0; step < STATE_STEPS; step++) {
                Appointment before = harness.requireAppointment(appointmentId);
                StatePair prev = new StatePair(
                        Objects.requireNonNull(before.getStatus()),
                        Objects.requireNonNull(before.getPayStatus()));

                runSingleStateOp(rng, harness, appointmentId, rng.nextInt(OP_COUNT));

                Appointment after = harness.requireAppointment(appointmentId);
                StatePair next = new StatePair(
                        Objects.requireNonNull(after.getStatus()),
                        Objects.requireNonNull(after.getPayStatus()));
                assertTransitionAllowed(trial.label(), prev, next);
            }
            Appointment finalState = harness.requireAppointment(appointmentId);
            assertThat(finalState.getStatus()).as(trial.label()).isNotNull();
        } finally {
            UserContext.clear();
        }
    }

    @ParameterizedTest
    @MethodSource("trials")
    void slotRefundConservationAcrossRandomLifecycle(Trial trial) {
        try {
            SplittableRandom rng = trial.random();
            int totalCapacity = PbtSupport.intRange(rng, 1, MAX_CAPACITY);
            AppointmentHarness harness = new AppointmentHarness(totalCapacity);
            List<Long> createdIds = new ArrayList<>();
            Map<Long, Boolean> everPaid = new HashMap<>();

            for (int step = 0; step < LIFECYCLE_STEPS; step++) {
                runLifecycleStep(rng, harness, createdIds, totalCapacity, everPaid);
                assertConservation(trial.label(), harness, everPaid);
            }
            assertThat(harness.schedule.getRemainNum())
                    .as(trial.label())
                    .isEqualTo(totalCapacity - harness.activeAppointmentCount());
        } finally {
            UserContext.clear();
        }
    }

    private static Long createInitialAppointment(AppointmentHarness harness, long petId,
                                                  boolean markExpired, boolean markPastDate) {
        AppointmentForm form = new AppointmentForm(petId, DOCTOR_ID, SCHEDULE_ID, "symptom", null);
        final Long[] idHolder = new Long[1];
        PbtSupport.withUserContext(clientUser(OWNER_ID), () -> {
            AppointmentVo vo = harness.service.create(form);
            idHolder[0] = Objects.requireNonNull(vo.id());
        });
        Appointment stored = harness.requireAppointment(idHolder[0]);
        if (markExpired) {
            stored.setCreateTime(PbtSupport.now().minusMinutes(EXPIRED_MINUTES_OFFSET));
        }
        if (markPastDate) {
            stored.setAppointmentDate(PbtSupport.today().minusDays(1));
        }
        return idHolder[0];
    }

    private static void runSingleStateOp(SplittableRandom rng, AppointmentHarness harness,
                                         Long appointmentId, int op) {
        LoginUser actor = randomActor(rng);
        PbtSupport.withUserContext(actor, () -> {
            try {
                dispatchStateOp(harness, appointmentId, op);
            } catch (BizException expected) {
                Objects.requireNonNull(expected.getMessage());
            }
        });
    }

    private static void dispatchStateOp(AppointmentHarness harness, Long id, int op) {
        switch (op) {
            case 0 -> harness.service.pay(id);
            case 1 -> harness.service.cancelByUser(id, "user cancel");
            case 2 -> harness.service.cancelByStaff(id, "staff cancel");
            case 3 -> harness.service.accept(id);
            case 4 -> harness.service.finish(id);
            case 5 -> harness.service.expireOne(id);
            default -> harness.service.markMissedOne(id);
        }
    }

    private static void runLifecycleStep(SplittableRandom rng, AppointmentHarness harness,
                                         List<Long> createdIds, int totalCapacity,
                                         Map<Long, Boolean> everPaid) {
        int op = createdIds.isEmpty() ? 0 : rng.nextInt(LIFECYCLE_OP_COUNT);
        if (op == 0) {
            long petId = PbtSupport.intRange(rng, 1, totalCapacity + EXTRA_PETS);
            try {
                Long id = createInitialAppointment(harness, petId, rng.nextBoolean(), rng.nextBoolean());
                createdIds.add(id);
                everPaid.put(id, false);
            } catch (BizException expected) {
                Objects.requireNonNull(expected.getMessage());
            }
            return;
        }
        Long targetId = PbtSupport.pick(rng, createdIds);
        runSingleStateOp(rng, harness, targetId, op - 1);
        Appointment current = harness.requireAppointment(targetId);
        if (current.getPayStatus() == PayStatus.PAID) {
            everPaid.put(targetId, true);
        }
    }

    private static void assertTransitionAllowed(String label, StatePair prev, StatePair next) {
        if (TERMINAL_STATES.contains(prev.status())) {
            assertThat(next).as(label).isEqualTo(prev);
            return;
        }
        if (next.equals(prev)) {
            return;
        }
        Set<StatePair> allowed = ALLOWED_NEXT.getOrDefault(prev, Set.of());
        assertThat(allowed).as(label + " invalid transition " + prev + " -> " + next).contains(next);
    }

    private static void assertConservation(String label, AppointmentHarness harness,
                                           Map<Long, Boolean> everPaid) {
        int total = Objects.requireNonNull(harness.schedule.getTotalNum());
        int remain = Objects.requireNonNull(harness.schedule.getRemainNum());
        long active = harness.activeAppointmentCount();
        assertThat(remain).as(label).isBetween(0, total);
        assertThat((long) remain).as(label).isEqualTo(total - active);
        for (Appointment appt : harness.appointments.values()) {
            if (appt.getPayStatus() == PayStatus.REFUNDED) {
                assertThat(appt.getStatus()).as(label).isEqualTo(AppointmentStatus.CANCELLED);
                assertThat(everPaid.getOrDefault(appt.getId(), false)).as(label).isTrue();
            }
        }
    }

    private static LoginUser randomActor(SplittableRandom rng) {
        return switch (rng.nextInt(MAX_CAPACITY / 2)) {
            case 0 -> clientUser(OWNER_ID);
            case 1 -> clientUser(OTHER_USER_ID);
            case 2 -> doctorUser(DOCTOR_ID);
            case 3 -> doctorUser(OTHER_DOCTOR_ID);
            default -> adminUser();
        };
    }

    private static LoginUser clientUser(long id) {
        LoginUser u = new LoginUser();
        u.setId(id);
        u.setTyp(TokenType.CLIENT);
        u.setRole(UserRole.USER);
        u.setUsername("u" + id);
        return u;
    }

    private static LoginUser doctorUser(long doctorId) {
        LoginUser u = new LoginUser();
        u.setId(DOCTOR_USER_ID);
        u.setTyp(TokenType.ADMIN);
        u.setRole(UserRole.DOCTOR);
        u.setDoctorId(doctorId);
        u.setUsername("d" + doctorId);
        return u;
    }

    private static LoginUser adminUser() {
        LoginUser u = new LoginUser();
        u.setId(ADMIN_ID);
        u.setTyp(TokenType.ADMIN);
        u.setRole(UserRole.ADMIN);
        u.setUsername("admin");
        return u;
    }

    private static final class AppointmentHarness {

        private final DoctorSchedule schedule;
        private final Map<Long, Appointment> appointments = new HashMap<>();
        private final AppointmentService service;
        private long nextApptId = 1L;

        private AppointmentHarness(int totalCapacity) {
            this.schedule = buildSchedule(totalCapacity);
            PetService petService = buildPetService();
            PetMapper petMapper = PbtSupport.proxy(PetMapper.class, (n, a) -> List.of());
            DoctorMapper doctorMapper = PbtSupport.proxy(DoctorMapper.class, this::handleDoctorMapper);
            DepartmentMapper deptMapper = PbtSupport.proxy(DepartmentMapper.class, (n, a) -> List.of());
            DoctorScheduleMapper scheduleMapper = PbtSupport.proxy(DoctorScheduleMapper.class, this::handleScheduleMapper);
            SysUserMapper sysUserMapper = PbtSupport.proxy(SysUserMapper.class, (n, a) -> List.of());
            MedicalRecordMapper recordMapper = PbtSupport.proxy(MedicalRecordMapper.class, (n, a) -> List.of());
            AppProperties props = new AppProperties();
            props.setPayTimeoutMinutes(PAY_TIMEOUT_MINUTES);
            PlatformTransactionManager txManager = PbtSupport.proxy(PlatformTransactionManager.class,
                    (n, a) -> "getTransaction".equals(n) ? new SimpleTransactionStatus() : null);

            this.service = new InMemoryAppointmentService(
                    petService, petMapper, doctorMapper, deptMapper,
                    scheduleMapper, sysUserMapper, recordMapper, props, txManager);
            AppointmentMapper apptMapper = PbtSupport.proxy(AppointmentMapper.class, this::handleAppointmentMapper);
            ReflectionTestUtils.setField(service, "baseMapper", apptMapper);
        }

        private Appointment requireAppointment(Long id) {
            return Objects.requireNonNull(appointments.get(id));
        }

        private long activeAppointmentCount() {
            return appointments.values().stream()
                    .filter(a -> a.getStatus() != AppointmentStatus.CANCELLED)
                    .count();
        }

        private static DoctorSchedule buildSchedule(int totalCapacity) {
            DoctorSchedule s = new DoctorSchedule();
            s.setId(SCHEDULE_ID);
            s.setDoctorId(DOCTOR_ID);
            s.setWorkDate(PbtSupport.today().plusDays(1));
            s.setPeriod(SchedulePeriod.MORNING);
            s.setStartTime(LocalTime.of(START_HOUR, 0));
            s.setEndTime(LocalTime.of(END_HOUR, LAST_MINUTE));
            s.setTotalNum(totalCapacity);
            s.setRemainNum(totalCapacity);
            s.setLastQueueNo(0);
            s.setStatus(EnableStatus.ENABLED);
            return s;
        }

        private PetService buildPetService() {
            SysUserMapper sum = PbtSupport.proxy(SysUserMapper.class, (n, a) -> List.of());
            return new PetService(sum, new FileStorageService(new AppProperties()),
                    org.mockito.Mockito.mock(org.springframework.jdbc.core.JdbcTemplate.class)) {
                @Override
                public Pet requireOwned(Long id) {
                    Pet p = new Pet();
                    p.setId(id);
                    p.setUserId(OWNER_ID);
                    p.setName("Pet" + id);
                    return p;
                }
            };
        }

        private @Nullable Object handleDoctorMapper(String name, @Nullable Object[] args) {
            if ("incrementAppointmentCount".equals(name)) {
                return 1;
            }
            Doctor d = buildDoctor();
            if ("selectBatchIds".equals(name)) {
                return List.of(d);
            }
            return d;
        }

        private static Doctor buildDoctor() {
            Doctor d = new Doctor();
            d.setId(DOCTOR_ID);
            d.setDepartmentId(DEPT_ID);
            d.setStatus(EnableStatus.ENABLED);
            d.setConsultationFee(BigDecimal.valueOf(FEE_VALUE));
            d.setName("Dr.Pbt");
            return d;
        }

        private @Nullable Object handleScheduleMapper(String name, @Nullable Object[] args) {
            return switch (name) {
                case "selectByIdForUpdate" -> copySchedule(schedule);
                case "tryOccupy" -> tryOccupySchedule();
                case "selectLastQueueNoForUpdate" -> schedule.getLastQueueNo();
                case "release" -> releaseSchedule();
                default -> null;
            };
        }

        private int tryOccupySchedule() {
            int remain = Objects.requireNonNull(schedule.getRemainNum());
            if (schedule.getStatus() != EnableStatus.ENABLED || remain <= 0) {
                return 0;
            }
            schedule.setRemainNum(remain - 1);
            schedule.setLastQueueNo(Objects.requireNonNull(schedule.getLastQueueNo()) + 1);
            return 1;
        }

        private int releaseSchedule() {
            int remain = Objects.requireNonNull(schedule.getRemainNum());
            int total = Objects.requireNonNull(schedule.getTotalNum());
            schedule.setRemainNum(Math.min(remain + 1, total));
            return 1;
        }

        private @Nullable Object handleAppointmentMapper(String name, @Nullable Object[] args) {
            if ("visitSites".equals(name)) return java.util.List.of();
            if ("selectByIdForUpdate".equals(name) || "selectById".equals(name)) {
                Long id = args == null ? null : (Long) args[0];
                return id == null ? null : copyAppointment(appointments.get(id));
            }
            if ("update".equals(name) && args != null && args[1] instanceof Wrapper<?> w) {
                return applyConditionalUpdate(w);
            }
            return null;
        }

        private int applyConditionalUpdate(Wrapper<?> wrapper) {
            LambdaUpdateWrapper<?> luw = (LambdaUpdateWrapper<?>) wrapper;
            String where = luw.getSqlSegment();
            String sqlSet = Objects.requireNonNull(luw.getSqlSet());
            Map<String, Object> params = luw.getParamNameValuePairs();
            Appointment target = findMatchingTarget(where, params);
            if (target == null) {
                return 0;
            }
            applySetAssignments(target, sqlSet, params);
            return 1;
        }

        private @Nullable Appointment findMatchingTarget(@Nullable String where, Map<String, Object> params) {
            Long id = null;
            AppointmentStatus reqStatus = null;
            PayStatus reqPayStatus = null;
            if (where != null) {
                Matcher m = SQL_PAIR.matcher(where);
                while (m.find()) {
                    Object val = params.get(m.group(2));
                    switch (m.group(1)) {
                        case "id" -> id = (Long) val;
                        case "status" -> reqStatus = (AppointmentStatus) val;
                        case "pay_status" -> reqPayStatus = (PayStatus) val;
                        default -> {
                        }
                    }
                }
            }
            Appointment candidate = id == null ? null : appointments.get(id);
            if (candidate == null) {
                return null;
            }
            if (reqStatus != null && candidate.getStatus() != reqStatus) {
                return null;
            }
            if (reqPayStatus != null && candidate.getPayStatus() != reqPayStatus) {
                return null;
            }
            return candidate;
        }

        private static void applySetAssignments(Appointment target, String sqlSet, Map<String, Object> params) {
            Matcher m = SQL_PAIR.matcher(sqlSet);
            while (m.find()) {
                Object val = params.get(m.group(2));
                switch (m.group(1)) {
                    case "status" -> target.setStatus((AppointmentStatus) val);
                    case "pay_status" -> target.setPayStatus((PayStatus) val);
                    case "pay_time" -> target.setPayTime((LocalDateTime) val);
                    case "pay_type" -> target.setPayType((String) val);
                    case "cancel_reason" -> target.setCancelReason((String) val);
                    case "cancel_by" -> target.setCancelBy((CancelSource) val);
                    case "cancel_time" -> target.setCancelTime((LocalDateTime) val);
                    case "accept_time" -> target.setAcceptTime((LocalDateTime) val);
                    case "finish_time" -> target.setFinishTime((LocalDateTime) val);
                    default -> {
                    }
                }
            }
        }

        private static DoctorSchedule copySchedule(DoctorSchedule src) {
            DoctorSchedule copy = new DoctorSchedule();
            copy.setId(src.getId());
            copy.setDoctorId(src.getDoctorId());
            copy.setWorkDate(src.getWorkDate());
            copy.setPeriod(src.getPeriod());
            copy.setStartTime(src.getStartTime());
            copy.setEndTime(src.getEndTime());
            copy.setTotalNum(src.getTotalNum());
            copy.setRemainNum(src.getRemainNum());
            copy.setLastQueueNo(src.getLastQueueNo());
            copy.setStatus(src.getStatus());
            return copy;
        }

        private static @Nullable Appointment copyAppointment(@Nullable Appointment src) {
            if (src == null) {
                return null;
            }
            Appointment copy = new Appointment();
            copy.setId(src.getId());
            copy.setOrderNo(src.getOrderNo());
            copy.setUserId(src.getUserId());
            copy.setPetId(src.getPetId());
            copy.setDoctorId(src.getDoctorId());
            copy.setDepartmentId(src.getDepartmentId());
            copy.setScheduleId(src.getScheduleId());
            copy.setAppointmentDate(src.getAppointmentDate());
            copy.setPeriod(src.getPeriod());
            copy.setStartTime(src.getStartTime());
            copy.setEndTime(src.getEndTime());
            copy.setQueueNo(src.getQueueNo());
            copy.setAmount(src.getAmount());
            copy.setPayStatus(src.getPayStatus());
            copy.setPayTime(src.getPayTime());
            copy.setCheckedInAt(src.getCheckedInAt());
            copy.setPayType(src.getPayType());
            copy.setStatus(src.getStatus());
            copy.setCreateTime(src.getCreateTime());
            return copy;
        }

        private static AppointmentLedger testLedger() {
            var ledger = org.mockito.Mockito.mock(AppointmentLedger.class);
            org.mockito.Mockito.when(ledger.now()).thenAnswer(invocation -> PbtSupport.now());
            return ledger;
        }

        private final class InMemoryAppointmentService extends AppointmentService {

            private InMemoryAppointmentService(PetService ps, PetMapper pm, DoctorMapper dm,
                                               DepartmentMapper dpm, DoctorScheduleMapper sm,
                                               SysUserMapper sum,
                                               MedicalRecordMapper mrm, AppProperties p,
                                               PlatformTransactionManager tm) {
                super(ps, pm, dm, dpm, sm, sum, mrm, p, tm, new FileStorageService(p), event -> {},
                        testLedger(),
                    org.mockito.Mockito.mock(BookingConditions.class), org.mockito.Mockito.mock(ConsultReferralService.class),
                    org.mockito.Mockito.mock(ClinicalGrantService.class), new CheckoutChannel(java.util.List.of(), "AUTO"));
            }

            @Override
            public boolean save(Appointment entity) {
                long id = nextApptId++;
                entity.setId(id);
                if (entity.getCreateTime() == null) {
                    entity.setCreateTime(PbtSupport.now());
                }
                appointments.put(id, Objects.requireNonNull(copyAppointment(entity)));
                return true;
            }

            @Override
            public long count(Wrapper<Appointment> queryWrapper) {
                AbstractWrapper<?, ?, ?> wrapper = (AbstractWrapper<?, ?, ?>) queryWrapper;
                wrapper.getSqlSegment();
                Long petId = null;
                Long scheduleId = null;
                for (Object val : wrapper.getParamNameValuePairs().values()) {
                    if (val instanceof Long l) {
                        if (petId == null) {
                            petId = l;
                        } else {
                            scheduleId = l;
                        }
                    }
                }
                Long targetPet = petId;
                Long targetSchedule = scheduleId;
                return appointments.values().stream()
                        .filter(a -> Objects.equals(a.getPetId(), targetPet)
                                && Objects.equals(a.getScheduleId(), targetSchedule)
                                && a.getStatus() != AppointmentStatus.CANCELLED)
                        .count();
            }
        }
    }
}
