package com.yuzhua.security;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import com.yuzhua.common.BizException;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class WorkspaceRegistry {
    public static final String COOKIE = "yz-space";
    public static final String ACTIVE = "state='ACTIVE' AND expires_at>NOW() "
            + "AND last_active_at>NOW()-INTERVAL 2 HOUR";

    @Value("${yuzhua.demo.enabled:false}")
    private boolean enabled;
    private final JdbcTemplate db;

    public boolean enabled() {
        return enabled;
    }

    /** 写事务起点获取共享锁，与关闭空间的状态更新串行。普通工作空间继续使用原有事务边界。 */
    public static void requireActiveForWrite(JdbcTemplate db, long workspace) {
        if (workspace == 1L) return;
        if (workspace <= 0 || db.queryForList("SELECT id FROM demo_workspace WHERE id=? AND "
                + ACTIVE + " FOR SHARE", Long.class, workspace).isEmpty()) {
            throw new BizException(401, "演示空间已关闭，请重新进入");
        }
    }

    public boolean valid(long id) {
        if (!enabled) {
            return id == 1L;
        }
        return id > 1 && !db.queryForList("SELECT id FROM demo_workspace WHERE id=? AND " + ACTIVE,
                Long.class, id).isEmpty();
    }

    boolean doctorActive(LoginUser user) {
        return !user.isDoctor() || !db.queryForList("SELECT id FROM doctor WHERE workspace_id=? AND id=? "
                + "AND status=1 AND deleted=0 AND clinic_id=COALESCE(?,1)", Long.class, user.getWorkspaceId(),
                user.getDoctorId(), user.getClinicId()).isEmpty();
    }

    public @Nullable Long resolve(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return null;
        }
        for (Cookie cookie : cookies) {
            if (COOKIE.equals(cookie.getName())) {
                var ids = db.queryForList("SELECT id FROM demo_workspace WHERE key_hash=UNHEX(SHA2(?,256)) AND "
                        + ACTIVE, Long.class, cookie.getValue());
                if (!ids.isEmpty()) {
                    long id = ids.getFirst();
                    db.update("UPDATE demo_workspace SET last_active_at=NOW() WHERE id=? AND " + ACTIVE
                            + " AND last_active_at<NOW()-INTERVAL 15 SECOND", id);
                    return id;
                }
            }
        }
        return null;
    }
}
