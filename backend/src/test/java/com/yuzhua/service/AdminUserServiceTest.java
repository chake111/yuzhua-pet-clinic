package com.yuzhua.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.dto.AuthDto;
import com.yuzhua.entity.AdminUser;
import com.yuzhua.entity.Department;
import com.yuzhua.entity.Doctor;
import com.yuzhua.mapper.AdminUserMapper;
import com.yuzhua.mapper.DepartmentMapper;
import com.yuzhua.mapper.DoctorMapper;
import com.yuzhua.security.JwtUtils;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.vo.AdminProfileVo;
import com.yuzhua.vo.LoginVo;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class AdminUserServiceTest {

    @Mock
    private AdminUserMapper adminUserMapper;
    @Mock
    private PasswordEncoder passwordEncoder;
    @Mock
    private JwtUtils jwtUtils;
    @Mock
    private DoctorMapper doctorMapper;
    @Mock
    private DepartmentMapper departmentMapper;

    private AdminUserService service;

    @BeforeAll
    static void initTableInfo() {
        MybatisConfiguration configuration = new MybatisConfiguration();
        for (Class<?> type : List.of(AdminUser.class, Doctor.class, Department.class)) {
            TableInfoHelper.initTableInfo(new MapperBuilderAssistant(configuration, "test"), type);
        }
    }

    @BeforeEach
    void setUp() {
        service = new AdminUserService(passwordEncoder, jwtUtils, doctorMapper, departmentMapper);
        ReflectionTestUtils.setField(service, "baseMapper", adminUserMapper);
    }

    @AfterEach
    void clearContext() {
        UserContext.clear();
    }

    @Test
    void loginPreventsEnumerationRejectsDisabledAndRefreshesLastLogin() {
        assertThat(catchThrowable(() -> service.login(new AuthDto.Login(null, "123456"))))
                .isInstanceOf(BizException.class)
                .hasMessage("账号或密码错误");
        assertThat(catchThrowable(() -> service.login(new AuthDto.Login("doc", null))))
                .isInstanceOf(BizException.class)
                .hasMessage("账号或密码错误");
        verify(adminUserMapper, never()).selectForLogin(any());

        when(adminUserMapper.selectForLogin("missing")).thenReturn(null);
        assertThat(catchThrowable(() -> service.login(new AuthDto.Login("missing", "123456"))))
                .isInstanceOf(BizException.class)
                .hasMessage("账号或密码错误");

        AdminUser admin = doctorAccount(5L, 9001L, EnableStatus.DISABLED);
        when(adminUserMapper.selectForLogin("doc5")).thenReturn(admin);
        when(passwordEncoder.matches("wrong", "$enc$")).thenReturn(false);
        assertThat(catchThrowable(() -> service.login(new AuthDto.Login("doc5", "wrong"))))
                .isInstanceOf(BizException.class)
                .hasMessage("账号或密码错误");

        when(passwordEncoder.matches("okpass", "$enc$")).thenReturn(true);
        assertThat(catchThrowable(() -> service.login(new AuthDto.Login("doc5", "okpass"))))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("停用");

        admin.setStatus(EnableStatus.ENABLED);
        Doctor doctor = new Doctor();
        doctor.setId(9001L);
        doctor.setName("李医生");
        doctor.setAvatar("/api/uploads/doc.png");
        doctor.setDepartmentId(30L);
        Department dep = new Department();
        dep.setId(30L);
        dep.setName("内科");
        when(doctorMapper.selectById(9001L)).thenReturn(doctor);
        when(departmentMapper.selectById(30L)).thenReturn(dep);
        when(jwtUtils.create(any())).thenReturn("admin-jwt");

        LoginVo vo = service.login(new AuthDto.Login("doc5", "okpass"));

        ArgumentCaptor<AdminUser> touchCaptor = ArgumentCaptor.forClass(AdminUser.class);
        verify(adminUserMapper).updateById(touchCaptor.capture());
        assertThat(touchCaptor.getValue().getId()).isEqualTo(5L);
        assertThat(touchCaptor.getValue().getLastLoginTime()).isNotNull();

        ArgumentCaptor<LoginUser> luCaptor = ArgumentCaptor.forClass(LoginUser.class);
        verify(jwtUtils).create(luCaptor.capture());
        LoginUser issued = luCaptor.getValue();
        assertThat(issued.getId()).isEqualTo(5L);
        assertThat(issued.getUsername()).isEqualTo("doc5");
        assertThat(issued.getName()).isEqualTo("李医生");
        assertThat(issued.getAvatar()).isEqualTo("/api/uploads/doc.png");
        assertThat(issued.getTyp()).isEqualTo(TokenType.ADMIN);
        assertThat(issued.getRole()).isEqualTo(UserRole.DOCTOR);
        assertThat(issued.getDoctorId()).isEqualTo(9001L);
        assertThat(issued.getTokenVersion()).isEqualTo(3);

        assertThat(vo.token()).isEqualTo("admin-jwt");
        assertThat(vo.avatar()).isEqualTo("/api/uploads/doc.png");
        assertThat(vo.doctorName()).isEqualTo("李医生");
        assertThat(vo.departmentName()).isEqualTo("内科");
    }

    @Test
    void loginHandlesUnboundAdminNullRoleNullDepartmentAndOwnAvatarPriority() {
        AdminUser admin = new AdminUser();
        admin.setId(9L);
        admin.setUsername("super9");
        admin.setPassword("$enc$");
        admin.setRealName("总管");
        admin.setAvatar("/api/uploads/admin.png");
        admin.setRole(null);
        admin.setDoctorId(null);
        admin.setStatus(EnableStatus.ENABLED);
        admin.setTokenVersion(1);
        when(adminUserMapper.selectForLogin("super9")).thenReturn(admin);
        when(passwordEncoder.matches("ok", "$enc$")).thenReturn(true);
        when(jwtUtils.create(any())).thenReturn("super-jwt");

        LoginVo vo = service.login(new AuthDto.Login("super9", "ok"));
        verify(doctorMapper, never()).selectById(any());
        assertThat(vo.role()).isNull();
        assertThat(vo.avatar()).isEqualTo("/api/uploads/admin.png");
        assertThat(vo.doctorName()).isNull();
        assertThat(vo.departmentName()).isNull();

        admin.setAvatar(null);
        admin.setDoctorId(9002L);
        Doctor docNoDep = new Doctor();
        docNoDep.setId(9002L);
        docNoDep.setName("王医生");
        docNoDep.setAvatar(null);
        docNoDep.setDepartmentId(99L);
        when(doctorMapper.selectById(9002L)).thenReturn(docNoDep);
        when(departmentMapper.selectById(99L)).thenReturn(null);

        LoginVo docVo = service.login(new AuthDto.Login("super9", "ok"));
        assertThat(docVo.avatar()).isNull();
        assertThat(docVo.doctorName()).isEqualTo("王医生");
        assertThat(docVo.departmentName()).isNull();
    }

    @Test
    void currentReturnsProfileOrThrows401WhenAccountMissing() {
        UserContext.set(new LoginUser(5L, "admin5", "管理员", null, TokenType.ADMIN, UserRole.ADMIN, null, 1, null));

        when(adminUserMapper.selectById(5L)).thenReturn(null);
        Throwable missing = catchThrowable(() -> service.current());
        assertThat(missing).isInstanceOf(BizException.class);
        assertThat(((BizException) missing).getCode()).isEqualTo(401);

        AdminUser admin = new AdminUser();
        admin.setId(5L);
        admin.setUsername("admin5");
        admin.setRealName("张管理");
        admin.setAvatar("/api/uploads/a.png");
        admin.setRole(AdminRole.ADMIN);
        admin.setStatus(EnableStatus.ENABLED);
        when(adminUserMapper.selectById(5L)).thenReturn(admin);

        AdminProfileVo vo = service.current();
        assertThat(vo.typ()).isEqualTo(TokenType.ADMIN);
        assertThat(vo.id()).isEqualTo(5L);
        assertThat(vo.name()).isEqualTo("张管理");
        assertThat(vo.avatar()).isEqualTo("/api/uploads/a.png");
        assertThat(vo.role()).isEqualTo(UserRole.ADMIN);
        assertThat(vo.doctorName()).isNull();
    }

    @Test
    void changePasswordVerifiesOldPasswordAndIncrementsTokenVersion() {
        UserContext.set(new LoginUser(5L, "doc5", "李医生", null, TokenType.ADMIN, UserRole.DOCTOR, 9001L, 3, null));

        when(adminUserMapper.selectWithPassword(5L)).thenReturn(null);
        assertThat(catchThrowable(() -> service.changePassword(new AuthDto.ChangePassword("oldpass", "newpass1"))))
                .isInstanceOf(BizException.class)
                .hasMessage("原密码不正确");

        AdminUser admin = doctorAccount(5L, 9001L, EnableStatus.ENABLED);
        when(adminUserMapper.selectWithPassword(5L)).thenReturn(admin);
        when(passwordEncoder.matches("wrong", "$enc$")).thenReturn(false);
        assertThat(catchThrowable(() -> service.changePassword(new AuthDto.ChangePassword("wrong", "newpass1"))))
                .isInstanceOf(BizException.class)
                .hasMessage("原密码不正确");
        verify(adminUserMapper, never()).update(any(), any());

        when(passwordEncoder.matches("oldpass", "$enc$")).thenReturn(true);
        when(passwordEncoder.encode("newpass1")).thenReturn("$newHash$");
        service.changePassword(new AuthDto.ChangePassword("oldpass", "newpass1"));

        ArgumentCaptor<LambdaUpdateWrapper<AdminUser>> wrapperCaptor = ArgumentCaptor.captor();
        verify(adminUserMapper).update(isNull(), wrapperCaptor.capture());
        LambdaUpdateWrapper<AdminUser> wrapper = wrapperCaptor.getValue();
        assertThat(wrapper.getSqlSet()).contains("token_version = token_version + 1");
        assertThat(wrapper.getParamNameValuePairs().values()).contains("$newHash$");
    }

    private static AdminUser doctorAccount(Long id, Long doctorId, EnableStatus status) {
        AdminUser a = new AdminUser();
        a.setId(id);
        a.setUsername("doc" + id);
        a.setPassword("$enc$");
        a.setRealName("李医生");
        a.setAvatar("  ");
        a.setRole(AdminRole.DOCTOR);
        a.setDoctorId(doctorId);
        a.setStatus(status);
        a.setTokenVersion(3);
        return a;
    }
}
