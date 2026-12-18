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

@Component
@RequiredArgsConstructor
public class AccountGuard {

    private final SysUserMapper sysUserMapper;
    private final AdminUserMapper adminUserMapper;

    @org.springframework.beans.factory.annotation.Value("${YUZHUA_SHOWCASE_ENABLED:false}")
    private boolean showcaseEnabled;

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
