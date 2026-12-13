package com.yuzhua.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.AbstractWrapper;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.NoticeStatus;
import com.yuzhua.domain.enums.NoticeType;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.dto.MedicalRecordForm;
import com.yuzhua.dto.NoticeForm;
import com.yuzhua.dto.PetForm;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.MedicalRecord;
import com.yuzhua.entity.Notice;
import com.yuzhua.entity.Pet;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.mapper.DepartmentMapper;
import com.yuzhua.mapper.DoctorMapper;
import com.yuzhua.mapper.NoticeMapper;
import com.yuzhua.mapper.PetMapper;
import com.yuzhua.mapper.SysUserMapper;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.vo.MedicalRecordVo;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.io.Serializable;
import java.lang.reflect.Proxy;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.function.Function;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;

/**
 * 表单写语义：显式 null 清空 vs 省略保留、生日推导月龄、公告首次发布时间与归属派生。
 *
 * <p>逐字段赋值断言已按单测准入原则移除；这里只锁会静默丢数据或越权的写语义不变量：
 * 显式 null 必须进 SET 才能清空，省略字段不得进 SET，归属与系统字段不来自请求体。
 */
class WriteSemanticsTest {

    @BeforeAll
    static void initTableInfo() {
        TableInfoHelper.initTableInfo(
                new MapperBuilderAssistant(new MybatisConfiguration(), "test"), Pet.class);
        TableInfoHelper.initTableInfo(
                new MapperBuilderAssistant(new MybatisConfiguration(), "test"), MedicalRecord.class);
    }

    @AfterEach
    void clearContext() {
        UserContext.clear();
    }

    static void asAdmin() {
        LoginUser admin = new LoginUser();
        admin.setId(1L);
        admin.setTyp(TokenType.ADMIN);
        admin.setRole(UserRole.ADMIN);
        UserContext.set(admin);
    }

    static void asClient() {
        LoginUser client = new LoginUser();
        client.setId(1L);
        client.setTyp(TokenType.CLIENT);
        client.setRole(UserRole.USER);
        UserContext.set(client);
    }

    static void asDoctor(long doctorId) {
        LoginUser doctor = new LoginUser();
        doctor.setId(99L);
        doctor.setTyp(TokenType.ADMIN);
        doctor.setRole(UserRole.DOCTOR);
        doctor.setDoctorId(doctorId);
        UserContext.set(doctor);
    }

    @SuppressWarnings("unchecked")
    static <T> T mapper(Class<T> type, Function<String, Object> result) {
        return (T) Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type},
                (proxy, method, args) -> result.apply(method.getName()));
    }

    // ---------------------------------------------------------------- 公告

    static class NoticeSvc extends NoticeService {
        Notice current;
        Notice saved;

        NoticeSvc() {
            super(new FileStorageService(new com.yuzhua.props.AppProperties()));
        }

        @Override
        public boolean save(Notice row) {
            row.setId(100L);
            saved = row;
            return true;
        }

        @Override
        public boolean updateById(Notice row) {
            saved = row;
            return true;
        }

        @Override
        public Notice require(Long id) {
            return current;
        }
    }

    static NoticeForm noticeForm(String title, NoticeType type, int topFlag, NoticeStatus status) {
        return new NoticeForm(title, "/api/uploads/cover.png", "摘要", "正文内容", type, topFlag, status);
    }

    @Test
    void noticeCreateAndUpdateHandleOmittedType() {
        asAdmin();
        NoticeSvc s = new NoticeSvc();
        s.create(new NoticeForm("草稿", null, null, null, null, null, NoticeStatus.DRAFT));
        assertEquals(NoticeType.NOTICE, s.saved.getType());

        s.current = new Notice();
        s.current.setId(9L);
        s.current.setType(NoticeType.GUIDE);
        s.current.setTopFlag(1);
        s.current.setStatus(NoticeStatus.DRAFT);
        s.update(9L, new NoticeForm("更新标题", null, null, null, null, null, null));
        assertEquals(NoticeType.GUIDE, s.saved.getType());
        assertEquals(1, s.saved.getTopFlag());
        assertEquals(NoticeStatus.DRAFT, s.saved.getStatus());
    }

    @Test
    void noticeCreateFirstPublishSetsPublishMetadata() {
        asAdmin();
        NoticeSvc s = new NoticeSvc();
        s.create(noticeForm("公告标题", NoticeType.ACTIVITY, 1, NoticeStatus.PUBLISHED));

        assertEquals(0, s.saved.getViewCount());
        assertEquals(1L, s.saved.getPublishBy());
        assertTrue(s.saved.getPublishTime() != null, "首次发布应写入发布时间");
    }

    @Test
    void noticeRemoveRejectsMissingNoticeBeforeDeleting() {
        NoticeService service = new NoticeService(new FileStorageService(new com.yuzhua.props.AppProperties()));
        ReflectionTestUtils.setField(service, "baseMapper",
                mapper(NoticeMapper.class, name -> name.equals("deleteById") ? 0 : null));
        assertEquals(404, assertThrows(BizException.class, () -> service.remove(99L)).getCode());
    }

    @Test
    void noticeEditPreservesPublishMetadata() {
        asAdmin();
        NoticeSvc s = new NoticeSvc();
        s.current = new Notice();
        s.current.setId(9L);
        s.current.setStatus(NoticeStatus.PUBLISHED);
        s.current.setPublishTime(java.time.LocalDateTime.now().minusDays(1));

        s.update(9L, noticeForm("公告标题（新）", NoticeType.GUIDE, 0, NoticeStatus.OFFLINE));

        assertEquals(9L, s.saved.getId(), "路径 id 优先于请求体");
        assertNull(s.saved.getViewCount(), "阅读量不在表单里，交给更新策略保留");
        assertNull(s.saved.getPublishTime(), "重新发布不刷新首次发布时间");
        assertNull(s.saved.getPublishBy());
        assertNull(s.saved.getCreateTime());
    }

    @Test
    void noticeFormFirstPublishSetsPublishMetadata() {
        asAdmin();
        NoticeSvc s = new NoticeSvc();
        s.current = new Notice();
        s.current.setId(9L);
        s.current.setStatus(NoticeStatus.DRAFT);
        s.current.setPublishTime(null);

        s.update(9L, noticeForm("首次发布", NoticeType.NOTICE, 0, NoticeStatus.PUBLISHED));

        assertEquals(1L, s.saved.getPublishBy());
        assertTrue(s.saved.getPublishTime() != null);
    }

    // ---------------------------------------------------------------- 宠物

    static class PetSvc extends PetService {
        Pet current;
        Pet saved;
        Wrapper<Pet> updated;

        PetSvc() {
            super(mapper(SysUserMapper.class, name -> null), new FileStorageService(new com.yuzhua.props.AppProperties()),
                    Mockito.mock(org.springframework.jdbc.core.JdbcTemplate.class));
        }

        @Override
        public boolean save(Pet row) {
            row.setId(100L);
            saved = row;
            return true;
        }

        @Override
        public boolean update(Pet row, Wrapper<Pet> query) {
            saved = row;
            updated = query;
            return true;
        }

        @Override
        public Pet requireOwned(Long id) {
            return current;
        }
    }

    static PetForm petForm() {
        PetForm f = new PetForm();
        f.setName("奶糖");
        f.setSpecies("猫");
        f.setBreed("英短");
        f.setGender(2);
        f.setBirthday(LocalDate.of(2022, 1, 15));
        f.setAgeMonth(0);
        f.setWeight(new BigDecimal("4.20"));
        f.setColor("蓝白");
        f.setIsNeutered(1);
        f.setVaccineStatus(2);
        f.setDewormFlag(1);
        f.setAvatar("/api/uploads/pet.png");
        f.setAllergy("海鲜");
        f.setMedicalHistory("无");
        f.setRemark("备注");
        return f;
    }

    @Test
    void petCreateDerivesOwnershipAndAgeMonth() {
        asClient();
        PetSvc s = new PetSvc();
        s.create(petForm());
        LocalDate birthday = LocalDate.of(2022, 1, 15);

        assertEquals(1L, s.saved.getUserId(), "归属只由登录态决定");
        assertEquals(birthday, s.saved.getBirthday());
        assertEquals((int) ChronoUnit.MONTHS.between(birthday, LocalDate.now()), s.saved.getAgeMonth(),
                "有生日时月龄按生日推导");
    }

    @Test
    void petFormClearsBirthdayAndWeightWhenSubmittedAsNull() {
        asClient();
        PetSvc s = new PetSvc();
        s.current = new Pet();
        s.current.setId(9L);
        s.current.setUserId(1L);
        s.current.setBirthday(LocalDate.of(2020, 1, 1));
        s.current.setAgeMonth(12);
        s.current.setWeight(new BigDecimal("3.00"));

        PetForm form = petForm();
        form.setBirthday(null);   // 显式清空
        form.setWeight(null);
        form.setAgeMonth(null);
        s.update(9L, form);

        assertEquals(9L, s.saved.getId(), "路径 id 优先于请求体");
        assertEquals(1L, s.saved.getUserId(), "归属不随请求变化");
        assertNull(s.saved.getBirthday());
        assertNull(s.saved.getWeight());
        assertEquals(12, s.saved.getAgeMonth(), "生日清空后保留原月龄");
        assertNull(s.saved.getCreateTime(), "系统时间不来自请求");
        assertNull(s.saved.getUpdateTime());
        String set = ((AbstractWrapper<?, ?, ?>) s.updated).getSqlSet();
        assertTrue(set != null && set.contains("birthday") && set.contains("weight"),
                "显式 null 必须写进 SET 才能清空");
    }

    @Test
    void petFormOmittedBirthdayAndWeightKeepExistingValues() {
        asClient();
        PetSvc s = new PetSvc();
        s.current = new Pet();
        s.current.setId(9L);
        s.current.setUserId(1L);
        s.current.setBirthday(LocalDate.of(2020, 1, 1));
        s.current.setAgeMonth(12);
        s.current.setWeight(new BigDecimal("3.00"));

        PetForm form = new PetForm();
        form.setName("奶糖");
        form.setSpecies("猫");
        form.setAgeMonth(null);
        s.update(9L, form);

        assertEquals((int) ChronoUnit.MONTHS.between(LocalDate.of(2020, 1, 1), LocalDate.now()),
                s.saved.getAgeMonth(), "省略生日时按原生日推导月龄");
        String set = ((AbstractWrapper<?, ?, ?>) s.updated).getSqlSet();
        assertTrue(set == null || (!set.contains("birthday") && !set.contains("weight")),
                "省略字段不应进入 SET");
    }

    // ---------------------------------------------------------------- 病历

    static class ApptService extends AppointmentService {
        Appointment appointment;

        ApptService() {
            super(null, null, null, null, null, null, null, null, null,
                    new FileStorageService(new com.yuzhua.props.AppProperties()), event -> {},
                    org.mockito.Mockito.mock(AppointmentLedger.class),
                    org.mockito.Mockito.mock(BookingConditions.class), org.mockito.Mockito.mock(ConsultReferralService.class),
                    org.mockito.Mockito.mock(ClinicalGrantService.class), new CheckoutChannel(java.util.List.of(), "AUTO"));
        }

        @Override
        public Appointment lockForWrite(Long id) {
            return appointment;
        }
    }

    static class RecordSvc extends MedicalRecordService {
        MedicalRecord current;
        MedicalRecord saved;
        Wrapper<MedicalRecord> updated;

        RecordSvc(AppointmentService appointmentService) {
            super(appointmentService,
                    mapper(DoctorMapper.class, name -> null),
                    mapper(PetMapper.class, name -> List.of()),
                    mapper(DepartmentMapper.class, name -> null),
                    new FileStorageService(new com.yuzhua.props.AppProperties()));
        }

        @Override
        public MedicalRecord getOne(Wrapper<MedicalRecord> query, boolean throwEx) {
            return current;
        }

        @Override
        public boolean save(MedicalRecord row) {
            row.setId(7L);
            saved = row;
            return true;
        }

        @Override
        public boolean update(MedicalRecord row, Wrapper<MedicalRecord> query) {
            saved = row;
            updated = query;
            return true;
        }

        @Override
        public MedicalRecord getById(Serializable id) {
            return current == null ? saved : current;
        }
    }

    static Appointment acceptedAppointment() {
        Appointment a = new Appointment();
        a.setId(11L);
        a.setStatus(AppointmentStatus.ACCEPTED);
        a.setUserId(1L);
        a.setPetId(2L);
        a.setDoctorId(5L);
        a.setDepartmentId(1L);
        a.setAppointmentDate(LocalDate.of(2026, 10, 1));
        return a;
    }

    private static MedicalRecord storedRecord() {
        Appointment a = acceptedAppointment();
        MedicalRecord row = new MedicalRecord();
        row.setId(7L);
        row.setRecordNo("MR7");
        row.setAppointmentId(a.getId());
        row.setUserId(a.getUserId());
        row.setPetId(a.getPetId());
        row.setDoctorId(a.getDoctorId());
        row.setDepartmentId(a.getDepartmentId());
        row.setVisitDate(a.getAppointmentDate());
        row.setDiagnosis("初诊");
        return row;
    }

    static MedicalRecordForm recordForm() {
        MedicalRecordForm f = new MedicalRecordForm();
        f.setChiefComplaint("呕吐两天");
        f.setPhysicalExam("体温正常");
        f.setDiagnosis("急性肠胃炎");
        f.setPrescription("蒙脱石散");
        f.setTreatment("补液");
        f.setAdvice("清淡饮食");
        f.setNextVisitDate(LocalDate.of(2026, 10, 8));
        f.setImages("/api/uploads/xray.png");
        return f;
    }

    @Test
    void unservedAppointmentsRejectBothNewAndHistoricalRecordWrites() {
        asDoctor(5L);
        ApptService appt = new ApptService();
        appt.appointment = acceptedAppointment();
        for (AppointmentStatus status : List.of(
                AppointmentStatus.PENDING, AppointmentStatus.MISSED, AppointmentStatus.CANCELLED)) {
            appt.appointment.setStatus(status);
            RecordSvc records = new RecordSvc(appt);
            assertThrows(BizException.class, () -> records.saveOrUpdateForAppointment(11L, recordForm()));
            records.current = storedRecord();
            assertThrows(BizException.class, () -> records.saveOrUpdateForAppointment(11L, recordForm()));
            assertNull(records.saved);
            assertNull(records.updated);
        }
    }

    @Test
    void onlyAssignedDoctorMayWriteAfterVisitFinishes() {
        ApptService appt = new ApptService();
        appt.appointment = acceptedAppointment();
        appt.appointment.setStatus(AppointmentStatus.FINISHED);
        RecordSvc records = new RecordSvc(appt);
        asAdmin();
        assertThrows(BizException.class, () -> records.saveOrUpdateForAppointment(11L, recordForm()));
        asDoctor(6L);
        assertThrows(BizException.class, () -> records.saveOrUpdateForAppointment(11L, recordForm()));
        assertNull(records.saved);

        asDoctor(5L);
        records.saveOrUpdateForAppointment(11L, recordForm());
        assertEquals(5L, records.saved.getDoctorId());
        records.current = records.saved;
        MedicalRecordForm revision = recordForm();
        revision.setDiagnosis("复诊后修订");
        records.saveOrUpdateForAppointment(11L, revision);
        assertEquals("复诊后修订", records.saved.getDiagnosis());
        assertEquals(7L, records.saved.getId());
    }

    @Test
    void medicalRecordCreateDerivesOwnershipFromAppointment() {
        asDoctor(5L);
        ApptService appt = new ApptService();
        appt.appointment = acceptedAppointment();
        RecordSvc s = new RecordSvc(appt);

        MedicalRecordVo created = s.saveOrUpdateForAppointment(11L, recordForm());

        assertEquals(7L, s.saved.getId());
        assertEquals(11L, s.saved.getAppointmentId());
        assertEquals(1L, s.saved.getUserId(), "归属来自预约单");
        assertEquals(2L, s.saved.getPetId());
        assertEquals(5L, s.saved.getDoctorId());
        assertEquals(1L, s.saved.getDepartmentId());
        assertEquals(LocalDate.of(2026, 10, 1), s.saved.getVisitDate(), "就诊日期来自预约单");
        assertTrue(s.saved.getRecordNo() != null && s.saved.getRecordNo().startsWith("MR"));
        assertEquals(7L, created.id());
    }

    @Test
    void medicalRecordFormClearsNextVisitDateWhenSubmittedAsNull() {
        asDoctor(5L);
        ApptService appt = new ApptService();
        appt.appointment = acceptedAppointment();
        RecordSvc s = new RecordSvc(appt);
        s.current = storedRecord();
        s.current.setNextVisitDate(LocalDate.of(2026, 10, 8));

        MedicalRecordForm form = recordForm();
        form.setNextVisitDate(null);
        form.setDiagnosis("复查正常");
        s.saveOrUpdateForAppointment(11L, form);

        assertEquals(7L, s.saved.getId());
        assertEquals(11L, s.saved.getAppointmentId());
        assertEquals("复查正常", s.saved.getDiagnosis());
        assertNull(s.saved.getNextVisitDate());
        assertEquals(LocalDate.of(2026, 10, 1), s.saved.getVisitDate(), "就诊日期仍取预约单");
        assertNull(s.saved.getUserId(), "修订不重写归属与编号字段");
        assertNull(s.saved.getPetId());
        assertNull(s.saved.getDoctorId());
        assertNull(s.saved.getDepartmentId());
        assertNull(s.saved.getRecordNo(), "修订不重新生成病历编号");
        assertNull(s.saved.getCreateTime(), "系统时间不来自请求");
        assertNull(s.saved.getUpdateTime());
        String set = ((AbstractWrapper<?, ?, ?>) s.updated).getSqlSet();
        assertTrue(set != null && set.contains("next_visit_date"), "显式 null 必须写进 SET 才能清空");
    }

    @Test
    void medicalRecordFormOmittedNextVisitDateKeepsExistingValue() {
        asDoctor(5L);
        ApptService appt = new ApptService();
        appt.appointment = acceptedAppointment();
        RecordSvc s = new RecordSvc(appt);
        s.current = storedRecord();

        MedicalRecordForm form = new MedicalRecordForm();
        form.setDiagnosis("继续观察");
        s.saveOrUpdateForAppointment(11L, form);

        String set = ((AbstractWrapper<?, ?, ?>) s.updated).getSqlSet();
        assertTrue(set == null || !set.contains("next_visit_date"), "省略复诊日期不应进入 SET");
    }

    @Test
    void firstWriteAndRevisionLockTheAppointmentBeforeReadingTheRecord() throws Exception {
        asDoctor(5L);
        var mapper = Mockito.mock(AppointmentMapper.class);
        var appointments = Mockito.mock(AppointmentService.class, Mockito.CALLS_REAL_METHODS);
        ReflectionTestUtils.setField(appointments, "baseMapper", mapper);
        Mockito.when(mapper.selectByIdForUpdate(11L)).thenReturn(acceptedAppointment());
        var records = Mockito.spy(new RecordSvc(appointments));

        records.saveOrUpdateForAppointment(11L, recordForm());
        records.current = records.saved;
        records.saveOrUpdateForAppointment(11L, recordForm());

        var order = Mockito.inOrder(mapper, records);
        order.verify(mapper).selectByIdForUpdate(11L);
        order.verify(records).getOne(any(), eq(false));
        order.verify(records).save(any());
        order.verify(mapper).selectByIdForUpdate(11L);
        order.verify(records).getOne(any(), eq(false));
        order.verify(records).update(any(MedicalRecord.class), any());
        assertEquals(Propagation.REQUIRED, MedicalRecordService.class.getMethod(
                "saveOrUpdateForAppointment", Long.class, MedicalRecordForm.class)
                .getAnnotation(Transactional.class).propagation());
        assertEquals(Propagation.MANDATORY, AppointmentService.class.getMethod("lockForWrite", Long.class)
                .getAnnotation(Transactional.class).propagation());
    }
}
