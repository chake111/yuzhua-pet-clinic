package com.yuzhua.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.Doctor;
import com.yuzhua.entity.DoctorReview;
import com.yuzhua.entity.Pet;
import com.yuzhua.entity.SysUser;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.mapper.AppointmentMapper.ServedCount;
import com.yuzhua.mapper.AppointmentMapper.TodayCard;
import com.yuzhua.mapper.DoctorMapper;
import com.yuzhua.mapper.DoctorReviewMapper;
import com.yuzhua.mapper.PetMapper;
import com.yuzhua.mapper.SysUserMapper;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.vo.DashboardVo;
import com.yuzhua.vo.DailyTrendItemVo;
import com.yuzhua.vo.NamedCountVo;
import com.yuzhua.vo.StatusCountVo;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.math.BigDecimal;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class StatsServiceTest {

    @Mock
    private AppointmentMapper appointmentMapper;
    @Mock
    private SysUserMapper sysUserMapper;
    @Mock
    private PetMapper petMapper;
    @Mock
    private DoctorMapper doctorMapper;
    @Mock
    private DoctorReviewMapper reviewMapper;

    private StatsService service;

    @BeforeAll
    static void initTableInfo() {
        MybatisConfiguration configuration = new MybatisConfiguration();
        for (Class<?> type : List.of(Appointment.class, Doctor.class, DoctorReview.class, Pet.class, SysUser.class)) {
            TableInfoHelper.initTableInfo(new MapperBuilderAssistant(configuration, "test"), type);
        }
    }

    @BeforeEach
    void setUp() {
        service = new StatsService(appointmentMapper, doctorMapper, reviewMapper);
        when(appointmentMapper.statDaily(anyInt(), any())).thenReturn(List.of());
        when(appointmentMapper.statStatus(anyInt(), any())).thenReturn(List.of());
        when(appointmentMapper.statDepartment(anyInt(), any())).thenReturn(List.of());
        when(appointmentMapper.statTopDoctors(anyInt(), anyInt())).thenReturn(List.of());
    }

    @AfterEach
    void clearContext() {
        UserContext.clear();
    }

    @Test
    void adminIgnoresBoundDoctorIdAndQueriesHospitalWideTotals() {
        UserContext.set(new LoginUser(1L, "admin", "管理员", null, TokenType.ADMIN, UserRole.ADMIN, 9001L, 1, null));

        TodayCard card = new TodayCard();
        card.setOrders(9L);
        card.setPending(2L);
        card.setAccepted(3L);
        card.setFinished(4L);
        card.setIncome(new BigDecimal("320.50"));
        when(appointmentMapper.todayCard(null)).thenReturn(card);
        ServedCount served = new ServedCount();
        served.setUsers(120L);
        served.setPets(185L);
        when(appointmentMapper.countServed(null)).thenReturn(served);
        when(doctorMapper.selectCount(any())).thenReturn(12L, 5L);
        when(reviewMapper.selectCount(any())).thenReturn(4L);
        when(appointmentMapper.selectCount(any())).thenReturn(2L);
        when(appointmentMapper.statDaily(14, null)).thenReturn(List.of(new DailyTrendItemVo("2026-11-30", 9L, new BigDecimal("320.50"))));
        when(appointmentMapper.statStatus(14, null)).thenReturn(List.of(new StatusCountVo(AppointmentStatus.FINISHED, 4L)));
        when(appointmentMapper.statDepartment(14, null)).thenReturn(List.of(new NamedCountVo("内科", 9L)));
        when(appointmentMapper.statTopDoctors(14, 8)).thenReturn(List.of(new NamedCountVo("李医生", 4L)));

        DashboardVo vo = service.dashboard(null);

        verify(appointmentMapper).todayCard(isNull());
        verify(appointmentMapper).countServed(isNull());
        verify(appointmentMapper).statDaily(14, null);
        verify(appointmentMapper).statStatus(14, null);
        verify(appointmentMapper).statDepartment(14, null);
        verify(appointmentMapper).statTopDoctors(14, 8);

        assertThat(vo.days()).isEqualTo(14);
        assertThat(vo.todayOrders()).isEqualTo(9L);
        assertThat(vo.todayIncome()).isEqualByComparingTo("320.50");
        assertThat(vo.totalUsers()).isEqualTo(120L);
        assertThat(vo.totalPets()).isEqualTo(185L);
        assertThat(vo.totalDoctors()).isEqualTo(12L);
        assertThat(vo.onlineDoctors()).isEqualTo(5L);
        assertThat(vo.reviewPendingReply()).isEqualTo(4L);
        assertThat(vo.unpaidTimeoutRisk()).isEqualTo(2L);
        assertThat(vo.trend()).hasSize(1);
        assertThat(vo.topDoctors()).hasSize(1);
    }

    @Test
    void doctorNarrowsMetricsToOwnDoctorIdAndUsesServedCount() {
        UserContext.set(new LoginUser(2L, "doc2", "李医生", null, TokenType.ADMIN, UserRole.DOCTOR, 9001L, 1, null));

        ServedCount served = new ServedCount();
        served.setUsers(18L);
        served.setPets(25L);
        when(appointmentMapper.countServed(9001L)).thenReturn(served);

        DashboardVo vo = service.dashboard(7);

        verify(appointmentMapper).todayCard(9001L);
        verify(appointmentMapper).countServed(9001L);
        verify(appointmentMapper).statDaily(7, 9001L);
        verify(appointmentMapper).statStatus(7, 9001L);
        verify(appointmentMapper).statDepartment(7, 9001L);
        verify(appointmentMapper).statTopDoctors(7, 8);
        verify(sysUserMapper, never()).selectCount(any());
        verify(petMapper, never()).selectCount(any());
        assertThat(vo.days()).isEqualTo(7);
        assertThat(vo.totalUsers()).isEqualTo(18L);
        assertThat(vo.totalPets()).isEqualTo(25L);

        UserContext.set(new LoginUser(3L, "unbound", "未绑医生", null, TokenType.ADMIN, UserRole.DOCTOR, null, 1, null));
        Throwable err = catchThrowable(() -> service.dashboard(7));
        assertThat(err).isInstanceOf(BizException.class);
        assertThat(((BizException) err).getCode()).isEqualTo(403);
    }

    @Test
    void clampsDaysWindowAndFallsBackNullAggregatesToZero() {
        UserContext.set(new LoginUser(2L, "doc2", "李医生", null, TokenType.ADMIN, UserRole.DOCTOR, 9001L, 1, null));
        TodayCard nullIncomeCard = new TodayCard();
        nullIncomeCard.setOrders(1L);
        nullIncomeCard.setIncome(null);
        ServedCount nullFieldsServed = new ServedCount();

        when(appointmentMapper.todayCard(9001L)).thenReturn(null, nullIncomeCard, null);
        when(appointmentMapper.countServed(9001L)).thenReturn(null, nullFieldsServed, null);
        when(doctorMapper.selectCount(any())).thenReturn(null);
        when(reviewMapper.selectCount(any())).thenReturn(null);
        when(appointmentMapper.selectCount(any())).thenReturn(null);

        DashboardVo zeroDays = service.dashboard(0);
        DashboardVo negativeDays = service.dashboard(-10);
        DashboardVo overDays = service.dashboard(365);

        verify(appointmentMapper, org.mockito.Mockito.times(2)).statDaily(eq(1), eq(9001L));
        verify(appointmentMapper).statDaily(eq(90), eq(9001L));
        assertThat(zeroDays.days()).isEqualTo(1);
        assertThat(zeroDays.todayOrders()).isZero();
        assertThat(zeroDays.todayIncome()).isEqualByComparingTo(BigDecimal.ZERO);
        assertThat(zeroDays.totalUsers()).isZero();
        assertThat(zeroDays.totalPets()).isZero();
        assertThat(zeroDays.totalDoctors()).isZero();
        assertThat(negativeDays.days()).isEqualTo(1);
        assertThat(negativeDays.todayIncome()).isEqualByComparingTo(BigDecimal.ZERO);
        assertThat(overDays.days()).isEqualTo(90);
    }
}
