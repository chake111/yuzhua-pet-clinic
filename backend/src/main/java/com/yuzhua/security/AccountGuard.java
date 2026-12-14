package com.yuzhua.security;

import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.entity.AdminUser;
import com.yuzhua.entity.SysUser;
import com.yuzhua.mapper.AdminUserMapper;
import com.yuzhua.mapper.SysUserMapper;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import java.util.Objects;
import java.time.Instant;

/**
 * 账号在登录之后是否仍然可用。
 *
 * JWT 无状态，签出去的 token 在有效期内一直验得过，所以"管理员停用了这个账号"
 * 或"账号本人改了密码"都不会自动生效。每个入口检查令牌到期、账号状态、后台身份变化
 * 以及账号令牌版本；REST、握手和 WebSocket 收发共用。
 *
 * 令牌版本是改密的撤销手段：改密在事务内把版本 +1，此前签发的令牌版本落后，
 * 到这里一律判定失效。缺版本声明的旧令牌同样拒绝——无法证明它没被撤销。
 */
@Component
@RequiredArgsConstructor
public class AccountGuard {

    private final SysUserMapper sysUserMapper;
    private final AdminUserMapper adminUserMapper;

    @org.springframework.beans.factory.annotation.Value("${YUZHUA_SHOWCASE_ENABLED:false}")
    private boolean showcaseEnabled;

    /** 校验令牌未过期、账号启用、后台角色与医生绑定未变化，且令牌版本与库中当前版本一致。 */
    public boolean active(LoginUser u) {
        if (u.getTyp() == null || u.getId() == null || u.getExpiresAt() == null
                || !Instant.now().isBefore(u.getExpiresAt())) {
            return false;
        }
        if (u.getWorkspaceId() != 1L && (!showcaseEnabled || !adminUserMapper.activeShowcase(u.getWorkspaceId()))) {
            return false;
        }
        long workspace = ClinicContext.workspaceId();
        Long clinic = ClinicContext.clinicId();
        try {
            ClinicContext.set(u.getWorkspaceId(), u.getClinicId());
            return activeInScope(u);
        } finally {
            ClinicContext.set(workspace, clinic);
        }
    }

    private boolean activeInScope(LoginUser u) {
        if (u.isClient()) {
            SysUser db = sysUserMapper.selectById(u.getId());
            return db != null && db.getStatus() == EnableStatus.ENABLED
                    && versionMatches(db.getTokenVersion(), u.getTokenVersion());
        }
        if (u.getTyp() != TokenType.ADMIN) {
            return false;
        }
        AdminUser db = adminUserMapper.selectById(u.getId());
        // 原因: 角色或医生绑定变化后旧令牌须失效，避免沿用旧身份访问后台数据
        return db != null && db.getStatus() == EnableStatus.ENABLED
                && Objects.equals(db.getRole() == null ? null : db.getRole().code(),
                u.getRole() == null ? null : u.getRole().code())
                && Objects.equals(db.getDoctorId(), u.getDoctorId())
                && Objects.equals(db.getClinicId(), u.getClinicId())
                && (!u.isDoctor() || adminUserMapper.activeDoctorAtClinic(u.getDoctorId(), u.getClinicId()))
                && versionMatches(db.getTokenVersion(), u.getTokenVersion());
    }

    private static boolean versionMatches(@Nullable Integer dbVersion, @Nullable Integer tokenVersion) {
        return dbVersion != null && tokenVersion != null && dbVersion.equals(tokenVersion);
    }
}
