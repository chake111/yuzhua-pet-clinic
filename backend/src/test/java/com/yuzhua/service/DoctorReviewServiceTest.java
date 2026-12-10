package com.yuzhua.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.dto.ReviewForm;
import com.yuzhua.entity.Appointment;
import com.yuzhua.entity.DoctorReview;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.mapper.DoctorMapper;
import com.yuzhua.mapper.DoctorReviewMapper;
import com.yuzhua.mapper.PetMapper;
import com.yuzhua.mapper.SysUserMapper;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.vo.ReviewVo;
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
import org.springframework.test.util.ReflectionTestUtils;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class DoctorReviewServiceTest {

    @Mock
    private DoctorReviewMapper reviewMapper;
    @Mock
    private SysUserMapper sysUserMapper;
    @Mock
    private AppointmentService appointmentService;
    @Mock
    private DoctorMapper doctorMapper;
    @Mock
    private AppointmentMapper appointmentMapper;
    @Mock
    private PetMapper petMapper;

    private DoctorReviewService service;

    @BeforeAll
    static void initTableInfo() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "test"), DoctorReview.class);
    }

    @BeforeEach
    void setUp() {
        service = new DoctorReviewService(sysUserMapper, appointmentService, doctorMapper, appointmentMapper, petMapper,
                new FileStorageService(new com.yuzhua.props.AppProperties()));
        ReflectionTestUtils.setField(service, "baseMapper", reviewMapper);
    }

    @AfterEach
    void clearContext() {
        UserContext.clear();
    }

    private static Appointment finishedAppointment() {
        Appointment a = new Appointment();
        a.setId(11L);
        a.setUserId(1L);
        a.setDoctorId(5L);
        a.setDepartmentId(2L);
        a.setStatus(AppointmentStatus.FINISHED);
        a.setIsReviewed(0);
        return a;
    }

    @Test
    void submitEnforcesEligibilityBoundsDuplicatesAndRefreshesDoctorStats() {
        assertThat(catchThrowable(() -> service.submit(new ReviewForm(11L, 0, null, null, null, null, null))))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("1-5");
        assertThat(catchThrowable(() -> service.submit(new ReviewForm(11L, 4, null, null, "  ", null, null))))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("低于 5 星");

        Appointment appt = finishedAppointment();
        UserContext.set(new LoginUser(1L, "client", "用户", null, TokenType.CLIENT, UserRole.USER, null, 1, null));
        appt.setStatus(AppointmentStatus.ACCEPTED);
        when(appointmentService.lockForWrite(11L)).thenReturn(appt);
        assertThat(catchThrowable(() -> service.submit(new ReviewForm(11L, 5, null, null, null, null, null))))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("完成后");

        appt.setStatus(AppointmentStatus.FINISHED);
        appt.setIsReviewed(1);
        assertThat(catchThrowable(() -> service.submit(new ReviewForm(11L, 5, null, null, null, null, null))))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("评价过");

        appt.setIsReviewed(0);
        when(reviewMapper.exists(any())).thenReturn(true, false);
        assertThat(catchThrowable(() -> service.submit(new ReviewForm(11L, 5, null, null, null, null, null))))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("评价过");

        when(reviewMapper.insert(any(DoctorReview.class))).thenAnswer(inv -> {
            ((DoctorReview) inv.getArgument(0)).setId(7L);
            return 1;
        });
        ReviewVo vo = service.submit(new ReviewForm(11L, 5, null, null, " ", " ", 1));
        assertThat(vo.attitudeScore()).isEqualTo(5);
        assertThat(vo.effectScore()).isEqualTo(5);
        assertThat(vo.isAnonymous()).isEqualTo(1);
        var order = inOrder(appointmentService, reviewMapper, doctorMapper);
        order.verify(appointmentService, org.mockito.Mockito.atLeastOnce()).lockForWrite(11L);
        order.verify(reviewMapper).insert(any(DoctorReview.class));
        order.verify(appointmentService).markReviewed(11L);
        order.verify(doctorMapper).selectByIdForUpdate(5L);
        order.verify(doctorMapper).refreshStats(5L);
    }

    @Test
    void replyIsolatesDoctorOwnershipAndChangeStatusRefreshesStats() {
        assertThat(catchThrowable(() -> service.reply(1L, " "))).isInstanceOf(BizException.class);
        assertThat(catchThrowable(() -> service.reply(1L, "x".repeat(501)))).isInstanceOf(BizException.class);

        DoctorReview review = new DoctorReview();
        review.setId(1L);
        review.setDoctorId(5L);
        review.setAppointmentId(11L);
        when(reviewMapper.selectById(1L)).thenReturn(review);

        UserContext.set(new LoginUser(88L, "doc6", "李医生", null, TokenType.ADMIN, UserRole.DOCTOR, 6L, 1, null));
        assertThat(catchThrowable(() -> service.reply(1L, "谢谢")))
                .isInstanceOf(BizException.class)
                .satisfies(e -> assertThat(((BizException) e).getCode()).isEqualTo(403));

        UserContext.set(new LoginUser(89L, "doc5", "王医生", null, TokenType.ADMIN, UserRole.DOCTOR, 5L, 1, null));
        service.reply(1L, " 祝早日康复 ");
        verify(reviewMapper).update(any(), any());

        assertThat(catchThrowable(() -> service.changeStatus(1L, null))).isInstanceOf(BizException.class);
        service.changeStatus(1L, EnableStatus.DISABLED);
        verify(doctorMapper).refreshStats(5L);
    }
}
