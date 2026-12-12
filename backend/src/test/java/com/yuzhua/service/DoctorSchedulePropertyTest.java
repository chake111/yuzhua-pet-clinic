package com.yuzhua.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.AbstractWrapper;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.domain.enums.SchedulePeriod;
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
import com.yuzhua.security.UserContext;
import com.yuzhua.support.PbtSupport;
import com.yuzhua.support.PbtSupport.Trial;
import com.yuzhua.vo.ScheduleBatchSummaryVo;
import com.yuzhua.vo.ScheduleVo;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.jspecify.annotations.NullMarked;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.SplittableRandom;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

@NullMarked
class DoctorSchedulePropertyTest {

    private static final long DOCTOR_ID = 7L;
    private static final long DEPT_ID = 3L;
    private static final int MAX_TOTAL = 50;
    private static final int MAX_UPDATE_TOTAL = 80;
    private static final int MAX_DATE_OFFSET = 60;
    private static final int UPDATE_STEPS = 8;
    private static final int MAX_BOOKED = 30;
    private static final int MAX_DELTA = 25;
    private static final int MAX_START_OFFSET = 10;
    private static final int MAX_BATCH_SPAN = 150;
    private static final int MAX_BATCH_LIMIT = 90;
    private static final int WEEK_DAYS = 7;
    private static final int MAX_PERIODS = 3;
    private static final int MORNING_START = 8;
    private static final int MORNING_END = 12;
    private static final int AFTERNOON_START = 13;
    private static final int AFTERNOON_END = 18;
    private static final int EVENING_START = 18;
    private static final int EVENING_END = 22;
    private static final int MINUTES_PER_HOUR = 60;
    private static final int FEE_VALUE = 60;

    @BeforeAll
    static void initTableInfo() {
        MybatisConfiguration configuration = new MybatisConfiguration();
        for (Class<?> type : List.of(DoctorSchedule.class, Appointment.class, Doctor.class, Department.class)) {
            TableInfoHelper.initTableInfo(new MapperBuilderAssistant(configuration, "test"), type);
        }
    }

    static Stream<Trial> trials() {
        return PbtSupport.trials();
    }

    @ParameterizedTest
    @MethodSource("trials")
    void capacityConservationAcrossRandomCreateAndUpdates(Trial trial) {
        try {
            SplittableRandom rng = trial.random();
            ScheduleHarness harness = new ScheduleHarness();
            SchedulePeriod period = PbtSupport.pick(rng, List.of(SchedulePeriod.values()));
            LocalTime[] times = randomWindow(rng, period);
            LocalDate workDate = PbtSupport.today().plusDays(PbtSupport.intRange(rng, 0, MAX_DATE_OFFSET));
            int initialTotal = PbtSupport.intRange(rng, 1, MAX_TOTAL);

            ScheduleVo created = harness.service.create(new ScheduleForm(
                    DOCTOR_ID, workDate, period, times[0], times[1], initialTotal, EnableStatus.ENABLED));
            Long scheduleId = Objects.requireNonNull(created.id());
            assertConservation(trial.label(), harness.requireStored(scheduleId), 0);

            for (int step = 0; step < UPDATE_STEPS; step++) {
                runConservationStep(trial, rng, harness, scheduleId, workDate, period, times);
            }
            assertThat(harness.requireStored(scheduleId).getRemainNum())
                    .as(trial.label())
                    .isEqualTo(Objects.requireNonNull(harness.requireStored(scheduleId).getTotalNum()) - harness.booked);
        } finally {
            UserContext.clear();
        }
    }

    @ParameterizedTest
    @MethodSource("trials")
    void capacityExpansionMonotonicityMetamorphic(Trial trial) {
        try {
            SplittableRandom rng = trial.random();
            ScheduleHarness harness = new ScheduleHarness();
            SchedulePeriod period = PbtSupport.pick(rng, List.of(SchedulePeriod.values()));
            LocalTime[] times = randomWindow(rng, period);
            LocalDate workDate = PbtSupport.today().plusDays(PbtSupport.intRange(rng, 0, MAX_DATE_OFFSET));
            int initialTotal = PbtSupport.intRange(rng, 1, MAX_TOTAL);

            ScheduleVo created = harness.service.create(new ScheduleForm(
                    DOCTOR_ID, workDate, period, times[0], times[1], initialTotal, null));
            Long scheduleId = Objects.requireNonNull(created.id());
            int booked = PbtSupport.intRange(rng, 0, Math.min(initialTotal, MAX_BOOKED));
            harness.setBooked(scheduleId, booked);

            int lowerTotal = Math.max(1, booked) + PbtSupport.intRange(rng, 0, MAX_DELTA);
            int upperTotal = lowerTotal + PbtSupport.intRange(rng, 0, MAX_DELTA);

            harness.service.update(scheduleId, new ScheduleEditForm(
                    DOCTOR_ID, workDate, period, times[0], times[1], lowerTotal));
            int remainLower = Objects.requireNonNull(harness.requireStored(scheduleId).getRemainNum());

            harness.service.update(scheduleId, new ScheduleEditForm(
                    DOCTOR_ID, workDate, period, times[0], times[1], upperTotal));
            int remainUpper = Objects.requireNonNull(harness.requireStored(scheduleId).getRemainNum());

            assertThat(remainUpper).as(trial.label()).isGreaterThanOrEqualTo(remainLower);
            assertThat(remainUpper - remainLower).as(trial.label()).isEqualTo(upperTotal - lowerTotal);
            assertThat(upperTotal - remainUpper).as(trial.label()).isEqualTo(booked);
        } finally {
            UserContext.clear();
        }
    }

    @ParameterizedTest
    @MethodSource("trials")
    void batchCreateEnforcesNinetyDayLimitAndConservation(Trial trial) {
        try {
            SplittableRandom rng = trial.random();
            ScheduleHarness harness = new ScheduleHarness();
            LocalDate startDate = PbtSupport.today().plusDays(PbtSupport.intRange(rng, 0, MAX_START_OFFSET));
            int spanDays = PbtSupport.intRange(rng, 1, MAX_BATCH_SPAN);
            LocalDate endDate = startDate.plusDays(spanDays - 1L);
            List<Integer> weekDays = randomWeekDays(rng);
            List<ScheduleBatchForm.PeriodTemplate> templates = randomTemplates(rng);
            Integer overrideTotal = rng.nextBoolean() ? PbtSupport.intRange(rng, 1, MAX_TOTAL) : null;
            ScheduleBatchForm form = new ScheduleBatchForm(
                    DOCTOR_ID, startDate, endDate, weekDays, templates, overrideTotal);

            if (spanDays > MAX_BATCH_LIMIT) {
                BizException err = PbtSupport.expectBiz(trial.label(), () -> harness.service.batchCreate(form));
                assertThat(err.getMessage()).as(trial.label()).contains("90");
                assertThat(harness.byId).as(trial.label()).isEmpty();
                return;
            }
            verifyValidBatch(trial, harness, form, startDate, endDate, weekDays, templates);
        } finally {
            UserContext.clear();
        }
    }

    private static void verifyValidBatch(Trial trial, ScheduleHarness harness, ScheduleBatchForm form,
                                         LocalDate startDate, LocalDate endDate, List<Integer> weekDays,
                                         List<ScheduleBatchForm.PeriodTemplate> templates) {
        ScheduleBatchSummaryVo first = harness.service.batchCreate(form);
        int expectedSlots = countMatchingDays(startDate, endDate, Set.copyOf(weekDays)) * templates.size();
        assertThat(first.created() + first.skipped()).as(trial.label()).isEqualTo(expectedSlots);
        for (DoctorSchedule item : harness.byId.values()) {
            assertConservation(trial.label(), item, 0);
            assertThat(item.getWorkDate()).as(trial.label()).isBetween(startDate, endDate);
            assertThat(weekDays).as(trial.label()).contains(Objects.requireNonNull(item.getWorkDate()).getDayOfWeek().getValue());
        }
        ScheduleBatchSummaryVo second = harness.service.batchCreate(form);
        assertThat(second.created()).as(trial.label()).isZero();
        assertThat(second.skipped()).as(trial.label()).isEqualTo(expectedSlots);
    }

    private static void runConservationStep(Trial trial, SplittableRandom rng, ScheduleHarness harness,
                                            Long scheduleId, LocalDate workDate, SchedulePeriod period,
                                            LocalTime[] times) {
        DoctorSchedule current = harness.requireStored(scheduleId);
        int remain = Objects.requireNonNull(current.getRemainNum());
        int action = rng.nextInt(MAX_PERIODS);
        if (action == 0 && remain > 0) {
            harness.setBooked(scheduleId, harness.booked + 1);
            assertConservation(trial.label(), harness.requireStored(scheduleId), harness.booked);
            return;
        }
        if (action == 1 && harness.booked > 0) {
            harness.setBooked(scheduleId, harness.booked - 1);
            assertConservation(trial.label(), harness.requireStored(scheduleId), harness.booked);
            return;
        }
        int candidateTotal = PbtSupport.intRange(rng, 0, MAX_UPDATE_TOTAL);
        ScheduleEditForm edit = new ScheduleEditForm(
                DOCTOR_ID, workDate, period, times[0], times[1], candidateTotal);
        if (candidateTotal < harness.booked) {
            int prevTotal = Objects.requireNonNull(current.getTotalNum());
            PbtSupport.expectBiz(trial.label(), () -> harness.service.update(scheduleId, edit));
            assertThat(harness.requireStored(scheduleId).getTotalNum()).as(trial.label()).isEqualTo(prevTotal);
            assertConservation(trial.label(), harness.requireStored(scheduleId), harness.booked);
            return;
        }
        harness.service.update(scheduleId, edit);
        assertConservation(trial.label(), harness.requireStored(scheduleId), harness.booked);
    }

    private static void assertConservation(String label, DoctorSchedule schedule, int expectedBooked) {
        int total = Objects.requireNonNull(schedule.getTotalNum());
        int remain = Objects.requireNonNull(schedule.getRemainNum());
        assertThat(total).as(label).isGreaterThanOrEqualTo(expectedBooked);
        assertThat(remain).as(label).isEqualTo(total - expectedBooked);
        assertThat(remain).as(label).isBetween(0, total);
    }

    private static int countMatchingDays(LocalDate start, LocalDate end, Set<Integer> weekDays) {
        int count = 0;
        LocalDate today = PbtSupport.today();
        for (LocalDate d = start; !d.isAfter(end); d = d.plusDays(1)) {
            if (!d.isBefore(today) && weekDays.contains(d.getDayOfWeek().getValue())) {
                count++;
            }
        }
        return count;
    }

    private static LocalTime[] randomWindow(SplittableRandom rng, SchedulePeriod period) {
        int minHour = switch (period) {
            case MORNING -> MORNING_START;
            case AFTERNOON -> AFTERNOON_START;
            case EVENING -> EVENING_START;
        };
        int maxHour = switch (period) {
            case MORNING -> MORNING_END;
            case AFTERNOON -> AFTERNOON_END;
            case EVENING -> EVENING_END;
        };
        int spanMinutes = (maxHour - minHour) * MINUTES_PER_HOUR;
        int startOffset = PbtSupport.intRange(rng, 0, spanMinutes - 1);
        int endOffset = PbtSupport.intRange(rng, startOffset + 1, spanMinutes);
        LocalTime base = LocalTime.of(minHour, 0);
        return new LocalTime[]{base.plusMinutes(startOffset), base.plusMinutes(endOffset)};
    }

    private static List<Integer> randomWeekDays(SplittableRandom rng) {
        Set<Integer> selected = new LinkedHashSet<>();
        int target = PbtSupport.intRange(rng, 1, WEEK_DAYS);
        while (selected.size() < target) {
            selected.add(PbtSupport.intRange(rng, 1, WEEK_DAYS));
        }
        return List.copyOf(selected);
    }

    private static List<ScheduleBatchForm.PeriodTemplate> randomTemplates(SplittableRandom rng) {
        Set<SchedulePeriod> chosen = new LinkedHashSet<>();
        int count = PbtSupport.intRange(rng, 1, MAX_PERIODS);
        List<SchedulePeriod> all = List.of(SchedulePeriod.values());
        while (chosen.size() < count) {
            chosen.add(PbtSupport.pick(rng, all));
        }
        List<ScheduleBatchForm.PeriodTemplate> out = new ArrayList<>(count);
        for (SchedulePeriod period : chosen) {
            LocalTime[] times = randomWindow(rng, period);
            out.add(new ScheduleBatchForm.PeriodTemplate(
                    period, times[0], times[1], PbtSupport.intRange(rng, 1, MAX_TOTAL)));
        }
        return out;
    }

    private record SlotKey(Long doctorId, LocalDate workDate, SchedulePeriod period) {
    }

    private static final class ScheduleHarness {

        private final Map<Long, DoctorSchedule> byId = new HashMap<>();
        private final Map<SlotKey, Long> slotIndex = new HashMap<>();
        private final DoctorScheduleService service;
        private long nextId = 1L;
        private int booked;

        private ScheduleHarness() {
            DoctorMapper doctorMapper = PbtSupport.proxy(DoctorMapper.class, (name, args) -> handleDoctorMapper(name));
            AppointmentMapper appointmentMapper = PbtSupport.proxy(AppointmentMapper.class, (name, args) -> (long) booked);
            DepartmentMapper departmentMapper = PbtSupport.proxy(DepartmentMapper.class, (name, args) -> List.of());
            DoctorScheduleMapper scheduleMapper = PbtSupport.proxy(DoctorScheduleMapper.class, this::handleScheduleMapper);
            this.service = new InMemoryScheduleService(doctorMapper, appointmentMapper, departmentMapper);
            ReflectionTestUtils.setField(service, "baseMapper", scheduleMapper);
        }

        private void setBooked(Long scheduleId, int newBooked) {
            DoctorSchedule schedule = requireStored(scheduleId);
            int total = Objects.requireNonNull(schedule.getTotalNum());
            booked = Math.min(newBooked, total);
            schedule.setRemainNum(total - booked);
        }

        private DoctorSchedule requireStored(Long id) {
            return Objects.requireNonNull(byId.get(id));
        }

        private Object handleDoctorMapper(String name) {
            Doctor d = new Doctor();
            d.setId(DOCTOR_ID);
            d.setDepartmentId(DEPT_ID);
            d.setStatus(EnableStatus.ENABLED);
            d.setName("Dr.Pbt");
            d.setConsultationFee(BigDecimal.valueOf(FEE_VALUE));
            if ("selectBatchIds".equals(name)) {
                return List.of(d);
            }
            return d;
        }

        private @Nullable Object handleScheduleMapper(String name, @Nullable Object[] args) {
            if ("selectByIdForUpdate".equals(name) || "selectById".equals(name)) {
                Long id = args == null ? null : (Long) args[0];
                return id == null ? null : copyOf(byId.get(id));
            }
            return null;
        }

        private boolean existsMatching(Wrapper<DoctorSchedule> query) {
            AbstractWrapper<?, ?, ?> wrapper = (AbstractWrapper<?, ?, ?>) query;
            wrapper.getSqlSegment();
            Collection<Object> vals = wrapper.getParamNameValuePairs().values();
            Long docId = null;
            LocalDate workDate = null;
            SchedulePeriod period = null;
            Long excludeId = null;
            for (Object val : vals) {
                if (val instanceof LocalDate d) {
                    workDate = d;
                } else if (val instanceof SchedulePeriod p) {
                    period = p;
                } else if (val instanceof Long l) {
                    if (docId == null) {
                        docId = l;
                    } else {
                        excludeId = l;
                    }
                }
            }
            if (docId == null || workDate == null || period == null) {
                return false;
            }
            Long existingId = slotIndex.get(new SlotKey(docId, workDate, period));
            return existingId != null && !Objects.equals(existingId, excludeId);
        }

        private void insertSchedule(DoctorSchedule row) {
            long id = nextId++;
            row.setId(id);
            DoctorSchedule stored = Objects.requireNonNull(copyOf(row));
            byId.put(id, stored);
            SlotKey key = new SlotKey(
                    Objects.requireNonNull(stored.getDoctorId()),
                    Objects.requireNonNull(stored.getWorkDate()),
                    Objects.requireNonNull(stored.getPeriod()));
            slotIndex.put(key, id);
        }

        private void updateSchedule(DoctorSchedule patch) {
            Long id = Objects.requireNonNull(patch.getId());
            DoctorSchedule existing = Objects.requireNonNull(byId.get(id));
            if (patch.getTotalNum() != null) {
                existing.setTotalNum(patch.getTotalNum());
            }
            if (patch.getRemainNum() != null) {
                existing.setRemainNum(patch.getRemainNum());
            }
            if (patch.getStatus() != null) {
                existing.setStatus(patch.getStatus());
            }
        }

        private static @Nullable DoctorSchedule copyOf(@Nullable DoctorSchedule src) {
            if (src == null) {
                return null;
            }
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

        private final class InMemoryScheduleService extends DoctorScheduleService {

            private InMemoryScheduleService(DoctorMapper dm, AppointmentMapper am, DepartmentMapper dpm) {
                super(dm, am, dpm, event -> {},
                    org.mockito.Mockito.mock(BookingConditions.class));
            }

            @Override
            public boolean exists(Wrapper<DoctorSchedule> query) {
                return existsMatching(query);
            }

            @Override
            public boolean save(DoctorSchedule row) {
                insertSchedule(row);
                return true;
            }

            @Override
            public boolean updateById(DoctorSchedule row) {
                updateSchedule(row);
                return true;
            }

            @Override
            public boolean saveBatch(Collection<DoctorSchedule> rows) {
                for (DoctorSchedule row : rows) {
                    insertSchedule(row);
                }
                return true;
            }
        }
    }
}
