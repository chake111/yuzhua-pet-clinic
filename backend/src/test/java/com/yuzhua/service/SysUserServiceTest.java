package com.yuzhua.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.dto.AuthDto;
import com.yuzhua.entity.SysUser;
import com.yuzhua.mapper.SysUserMapper;
import com.yuzhua.security.JwtUtils;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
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

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class SysUserServiceTest {

    @Mock
    private SysUserMapper sysUserMapper;
    @Mock
    private PasswordEncoder passwordEncoder;
    @Mock
    private JwtUtils jwtUtils;
    @Mock
    private PetService petService;
    @Mock
    private AppointmentService appointmentService;

    private SysUserService service;

    @BeforeAll
    static void initTableInfo() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "test"), SysUser.class);
    }

    @BeforeEach
    void setUp() {
        service = new SysUserService(passwordEncoder, jwtUtils, petService, appointmentService,
                org.mockito.Mockito.mock(FileStorageService.class));
        ReflectionTestUtils.setField(service, "baseMapper", sysUserMapper);
    }

    @AfterEach
    void clearContext() {
        UserContext.clear();
    }

    @Test
    void registerEnforcesUniquenessAndInitializesTokenVersion() {
        when(sysUserMapper.exists(any())).thenReturn(true, false, true, false, false);
        assertThat(catchThrowable(() -> service.register(new AuthDto.Register("u1", "pw", "昵称", "13800000001", null, null))))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("账号");
        assertThat(catchThrowable(() -> service.register(new AuthDto.Register("u1", "pw", "昵称", "13800000001", null, null))))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("手机号");

        when(passwordEncoder.encode("secret")).thenReturn("$hash$");
        when(jwtUtils.create(any())).thenReturn("jwt-token");
        when(sysUserMapper.insert(any(SysUser.class))).thenAnswer(inv -> {
            SysUser u = inv.getArgument(0);
            u.setId(7L);
            return 1;
        });

        LoginVo vo = service.register(new AuthDto.Register("u2", "secret", "小七", "13800000002", "a@b.c", null));
        ArgumentCaptor<SysUser> saved = ArgumentCaptor.forClass(SysUser.class);
        verify(sysUserMapper).insert(saved.capture());
        assertThat(saved.getValue().getTokenVersion()).isEqualTo(1);
        assertThat(saved.getValue().getStatus()).isEqualTo(EnableStatus.ENABLED);
        assertThat(saved.getValue().getGender()).isZero();
        assertThat(vo.token()).isEqualTo("jwt-token");
    }

    @Test
    void loginPreventsAccountEnumerationAndRejectsDisabledUsers() {
        when(sysUserMapper.selectForLogin("missing")).thenReturn(null);
        assertThat(catchThrowable(() -> service.login(new AuthDto.Login("missing", "123456"))))
                .isInstanceOf(BizException.class)
                .hasMessage("账号或密码错误");

        SysUser user = new SysUser();
        user.setId(8L);
        user.setUsername("u8");
        user.setPassword("$enc$");
        user.setStatus(EnableStatus.DISABLED);
        user.setTokenVersion(2);
        when(sysUserMapper.selectForLogin("u8")).thenReturn(user);
        when(passwordEncoder.matches("wrong", "$enc$")).thenReturn(false);
        assertThat(catchThrowable(() -> service.login(new AuthDto.Login("u8", "wrong"))))
                .isInstanceOf(BizException.class)
                .hasMessage("账号或密码错误");

        when(passwordEncoder.matches("ok", "$enc$")).thenReturn(true);
        assertThat(catchThrowable(() -> service.login(new AuthDto.Login("u8", "ok"))))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("停用");

        user.setStatus(EnableStatus.ENABLED);
        when(jwtUtils.create(any())).thenReturn("jwt-ok");
        LoginVo vo = service.login(new AuthDto.Login("u8", "ok"));
        assertThat(vo.token()).isEqualTo("jwt-ok");
        verify(sysUserMapper).updateById(any(SysUser.class));
    }

    @Test
    void changePasswordVerifiesOldPasswordAndUpdatesTokenVersion() {
        UserContext.set(new LoginUser(8L, "u8", "小八", null, TokenType.CLIENT, UserRole.USER, null, 1, null));
        SysUser user = new SysUser();
        user.setId(8L);
        user.setPassword("$old$");
        when(sysUserMapper.selectWithPassword(8L)).thenReturn(user);
        when(passwordEncoder.matches("bad", "$old$")).thenReturn(false);

        assertThat(catchThrowable(() -> service.changePassword(new AuthDto.ChangePassword("bad", "newpass"))))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("原密码");

        when(passwordEncoder.matches("oldpass", "$old$")).thenReturn(true);
        when(passwordEncoder.encode("newpass")).thenReturn("$new$");
        service.changePassword(new AuthDto.ChangePassword("oldpass", "newpass"));
        verify(sysUserMapper).update(any(), any());
    }
}
