package com.yuzhua.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.PayStatus;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.Doctor;
import com.yuzhua.entity.DoctorReview;
import com.yuzhua.entity.Pet;
import com.yuzhua.entity.SysUser;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.mapper.DoctorMapper;
import com.yuzhua.mapper.DoctorReviewMapper;
import com.yuzhua.mapper.PetMapper;
import com.yuzhua.mapper.SysUserMapper;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.support.PbtSupport;
import com.yuzhua.support.PbtSupport.Trial;
import com.yuzhua.vo.DailyTrendItemVo;
import com.yuzhua.vo.DashboardVo;
import com.yuzhua.vo.NamedCountVo;
import com.yuzhua.vo.StatusCountVo;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.jspecify.annotations.NullMarked;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.SplittableRandom;
import java.util.TreeMap;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

@NullMarked
class StatsWindowPropertyTest {

    private static final int DEFAULT_DAYS = 14;
    private static final int MAX_DAYS = 90;
    private static final int TOP_DOCTORS_LIMIT = 8;
    private static final int NEG_BOUND = -500;
    private static final int POS_BOUND = 500;
    private static final int DAYS_BUCKET_COUNT = 5;
    private static final int BUCKET_NULL = 0;
    private static final int BUCKET_MIN_VALUE = 1;
    private static final int BUCKET_MAX_VALUE = 2;
    private static final int BUCKET_LOW = 3;
    private static final int MIN_SYNTHETIC_ROWS = 5;
    private static final int MAX_SYNTHETIC_ROWS = 40;
    private static final int MAX_LOOKBACK_DAYS = 120;
    private static final int WINDOW_LOW = -30;
    private static final int WINDOW_HIGH = 150;
    private static final int MAX_DEPT_ID = 4;
    private static final int MAX_DOC_ID = 10;
    private static final int MIN_FEE = 20;
    private static final int MAX_FEE = 200;
    private static final long ADMIN_USER_ID = 1L;
    private static final long DOCTOR_USER_ID = 2L;
    private static final long BOUND_DOCTOR_ID = 3L;
    private static final DateTimeFormatter DAY_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd");

    @BeforeAll
    static void initTableInfo() {
        MybatisConfiguration configuration = new MybatisConfiguration();
        for (Class<?> type : List.of(Appointment.class, SysUser.class, Pet.class, Doctor.class, DoctorReview.class)) {
            TableInfoHelper.initTableInfo(new MapperBuilderAssistant(configuration, "test"), type);
        }
    }

    static Stream<Trial> trials() {
        return PbtSupport.trials();
    }

    @ParameterizedTest
    @MethodSource("trials")
    void daysClampingIntoOneToNinety(Trial trial) {
        try {
            SplittableRandom rng = trial.random();
            StatsHarness harness = new StatsHarness(List.of());
            @Nullable Integer inputDays = randomCandidateDays(rng);
            LoginUser actor = rng.nextBoolean() ? adminUser() : doctorUser(BOUND_DOCTOR_ID);

            final DashboardVo[] holder = new DashboardVo[1];
            PbtSupport.withUserContext(actor, () -> holder[0] = harness.service.dashboard(inputDays));
            DashboardVo vo = Objects.requireNonNull(holder[0]);

            int expected = inputDays == null ? DEFAULT_DAYS : Math.clamp(inputDays, 1, MAX_DAYS);
            assertThat(vo.days()).as(trial.label()).isBetween(1, MAX_DAYS).isEqualTo(expected);
            assertThat(harness.observedWindows).as(trial.label()).containsExactly(expected, expected, expected, expected);
        } finally {
            UserContext.clear();
        }
    }

    @ParameterizedTest
    @MethodSource("trials")
    void windowExpansionMonotonicNonDecreasingAndBoundarySaturation(Trial trial) {
        try {
            SplittableRandom rng = trial.random();
            List<Appointment> rows = randomAppointments(rng);
            StatsHarness harness = new StatsHarness(rows);
            int a = PbtSupport.intRange(rng, WINDOW_LOW, WINDOW_HIGH);
            int b = PbtSupport.intRange(rng, WINDOW_LOW, WINDOW_HIGH);
            int d1 = Math.min(a, b);
            int d2 = Math.max(a, b);
            LoginUser actor = rng.nextBoolean() ? adminUser() : doctorUser(PbtSupport.intRange(rng, 1, MAX_DOC_ID));

            DashboardVo vo1 = callDashboard(actor, harness.service, d1);
            DashboardVo vo2 = callDashboard(actor, harness.service, d2);

            assertThat(vo1.days()).as(trial.label()).isBetween(1, MAX_DAYS);
            assertThat(vo2.days()).as(trial.label()).isBetween(vo1.days(), MAX_DAYS);
            assertThat(sumStatus(vo2.statusDist())).as(trial.label()).isGreaterThanOrEqualTo(sumStatus(vo1.statusDist()));
            assertThat(sumNamed(vo2.deptDist())).as(trial.label()).isGreaterThanOrEqualTo(sumNamed(vo1.deptDist()));
            assertThat(sumTrendCount(vo2.trend())).as(trial.label()).isGreaterThanOrEqualTo(sumTrendCount(vo1.trend()));
            assertThat(sumTrendIncome(vo2.trend())).as(trial.label())
                    .isGreaterThanOrEqualTo(sumTrendIncome(vo1.trend()));
            if ((d1 >= MAX_DAYS && d2 >= MAX_DAYS) || (d1 <= 1 && d2 <= 1)) {
                assertThat(vo2.days()).as(trial.label()).isEqualTo(vo1.days());
                assertThat(vo2.statusDist()).as(trial.label()).isEqualTo(vo1.statusDist());
            }
        } finally {
            UserContext.clear();
        }
    }

    private static DashboardVo callDashboard(LoginUser actor, StatsService service, int days) {
        final DashboardVo[] holder = new DashboardVo[1];
        PbtSupport.withUserContext(actor, () -> holder[0] = service.dashboard(days));
        return Objects.requireNonNull(holder[0]);
    }

    private static @Nullable Integer randomCandidateDays(SplittableRandom rng) {
        return switch (rng.nextInt(DAYS_BUCKET_COUNT)) {
            case BUCKET_NULL -> null;
            case BUCKET_MIN_VALUE -> Integer.MIN_VALUE;
            case BUCKET_MAX_VALUE -> Integer.MAX_VALUE;
            case BUCKET_LOW -> PbtSupport.intRange(rng, NEG_BOUND, 0);
            default -> PbtSupport.intRange(rng, 1, POS_BOUND);
        };
    }

    private static List<Appointment> randomAppointments(SplittableRandom rng) {
        int count = PbtSupport.intRange(rng, MIN_SYNTHETIC_ROWS, MAX_SYNTHETIC_ROWS);
        LocalDate today = PbtSupport.today();
        List<AppointmentStatus> statuses = List.of(AppointmentStatus.values());
        List<Appointment> list = new ArrayList<>(count);
        for (int i = 0; i < count; i++) {
            Appointment a = new Appointment();
            a.setId((long) (i + 1));
            a.setDoctorId((long) PbtSupport.intRange(rng, 1, MAX_DOC_ID));
            a.setDepartmentId((long) PbtSupport.intRange(rng, 1, MAX_DEPT_ID));
            a.setAppointmentDate(today.minusDays(PbtSupport.intRange(rng, 0, MAX_LOOKBACK_DAYS)));
            a.setStatus(PbtSupport.pick(rng, statuses));
            a.setPayStatus(rng.nextBoolean() ? PayStatus.PAID : PayStatus.UNPAID);
            a.setAmount(BigDecimal.valueOf(PbtSupport.intRange(rng, MIN_FEE, MAX_FEE)));
            list.add(a);
        }
        return list;
    }

    private static long sumStatus(List<StatusCountVo> items) {
        return items.stream().mapToLong(StatusCountVo::cnt).sum();
    }

    private static long sumNamed(List<NamedCountVo> items) {
        return items.stream().mapToLong(NamedCountVo::cnt).sum();
    }

    private static long sumTrendCount(List<DailyTrendItemVo> items) {
        return items.stream().mapToLong(DailyTrendItemVo::cnt).sum();
    }

    private static BigDecimal sumTrendIncome(List<DailyTrendItemVo> items) {
        return items.stream().map(DailyTrendItemVo::income).reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    private static LoginUser adminUser() {
        LoginUser u = new LoginUser();
        u.setId(ADMIN_USER_ID);
        u.setTyp(TokenType.ADMIN);
        u.setRole(UserRole.ADMIN);
        u.setUsername("admin");
        return u;
    }

    private static LoginUser doctorUser(long doctorId) {
        LoginUser u = new LoginUser();
        u.setId(DOCTOR_USER_ID);
        u.setTyp(TokenType.ADMIN);
        u.setRole(UserRole.DOCTOR);
        u.setDoctorId(doctorId);
        u.setUsername("doctor" + doctorId);
        return u;
    }

    private static final class StatsHarness {

        private final List<Appointment> rows;
        private final List<Integer> observedWindows = new ArrayList<>();
        private final StatsService service;

        private StatsHarness(List<Appointment> rows) {
            this.rows = rows;
            AppointmentMapper apptMapper = PbtSupport.proxy(AppointmentMapper.class, this::handleApptMapper);
            SysUserMapper userMapper = PbtSupport.proxy(SysUserMapper.class, (n, a) -> 0L);
            PetMapper petMapper = PbtSupport.proxy(PetMapper.class, (n, a) -> 0L);
            DoctorMapper doctorMapper = PbtSupport.proxy(DoctorMapper.class, (n, a) -> 0L);
            DoctorReviewMapper reviewMapper = PbtSupport.proxy(DoctorReviewMapper.class, (n, a) -> 0L);
            this.service = new StatsService(apptMapper, userMapper, petMapper, doctorMapper, reviewMapper);
        }

        private @Nullable Object handleApptMapper(String name, @Nullable Object[] args) {
            return switch (name) {
                case "todayCard" -> new AppointmentMapper.TodayCard();
                case "countServed" -> new AppointmentMapper.ServedCount();
                case "selectCount" -> 0L;
                case "statDaily" -> statDaily((int) Objects.requireNonNull(args)[0], (Long) args[1]);
                case "statStatus" -> statStatus((int) Objects.requireNonNull(args)[0], (Long) args[1]);
                case "statDepartment" -> statDepartment((int) Objects.requireNonNull(args)[0], (Long) args[1]);
                case "statTopDoctors" -> statTopDoctors((int) Objects.requireNonNull(args)[0],
                        (int) Objects.requireNonNull(args)[1]);
                default -> null;
            };
        }

        private List<DailyTrendItemVo> statDaily(int days, @Nullable Long doctorId) {
            observedWindows.add(days);
            Map<String, List<Appointment>> byDay = new TreeMap<>();
            for (Appointment a : inWindow(days, doctorId)) {
                String day = Objects.requireNonNull(a.getAppointmentDate()).format(DAY_FMT);
                byDay.computeIfAbsent(day, k -> new ArrayList<>()).add(a);
            }
            List<DailyTrendItemVo> out = new ArrayList<>(byDay.size());
            for (Map.Entry<String, List<Appointment>> e : byDay.entrySet()) {
                BigDecimal income = e.getValue().stream()
                        .filter(a -> a.getPayStatus() == PayStatus.PAID)
                        .map(a -> Objects.requireNonNullElse(a.getAmount(), BigDecimal.ZERO))
                        .reduce(BigDecimal.ZERO, BigDecimal::add);
                out.add(new DailyTrendItemVo(e.getKey(), e.getValue().size(), income));
            }
            return out;
        }

        private List<StatusCountVo> statStatus(int days, @Nullable Long doctorId) {
            observedWindows.add(days);
            Map<AppointmentStatus, Long> counts = new EnumMap<>(AppointmentStatus.class);
            for (Appointment a : inWindow(days, doctorId)) {
                AppointmentStatus status = Objects.requireNonNull(a.getStatus());
                counts.merge(status, 1L, Long::sum);
            }
            return counts.entrySet().stream()
                    .map(e -> new StatusCountVo(e.getKey(), e.getValue()))
                    .toList();
        }

        private List<NamedCountVo> statDepartment(int days, @Nullable Long doctorId) {
            observedWindows.add(days);
            Map<String, Long> counts = new HashMap<>();
            for (Appointment a : inWindow(days, doctorId)) {
                if (a.getStatus() != AppointmentStatus.CANCELLED) {
                    counts.merge("dept-" + a.getDepartmentId(), 1L, Long::sum);
                }
            }
            return counts.entrySet().stream()
                    .sorted(Map.Entry.<String, Long>comparingByValue().reversed())
                    .map(e -> new NamedCountVo(e.getKey(), e.getValue()))
                    .toList();
        }

        private List<NamedCountVo> statTopDoctors(int days, int limit) {
            observedWindows.add(days);
            Map<String, Long> counts = new HashMap<>();
            for (Appointment a : inWindow(days, null)) {
                if (a.getStatus() == AppointmentStatus.FINISHED) {
                    counts.merge("doc-" + a.getDoctorId(), 1L, Long::sum);
                }
            }
            return counts.entrySet().stream()
                    .sorted(Map.Entry.comparingByValue(Comparator.reverseOrder()))
                    .limit(Math.min(limit, TOP_DOCTORS_LIMIT))
                    .map(e -> new NamedCountVo(e.getKey(), e.getValue()))
                    .toList();
        }

        private List<Appointment> inWindow(int days, @Nullable Long doctorId) {
            LocalDate today = PbtSupport.today();
            LocalDate start = today.minusDays(days);
            return rows.stream()
                    .filter(a -> doctorId == null || Objects.equals(a.getDoctorId(), doctorId))
                    .filter(a -> {
                        LocalDate d = a.getAppointmentDate();
                        return d != null && !d.isBefore(start) && !d.isAfter(today);
                    })
                    .toList();
        }
    }
}
