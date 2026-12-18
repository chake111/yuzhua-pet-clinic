package com.yuzhua.security;

import com.yuzhua.common.BizException;
import org.jspecify.annotations.Nullable;

public final class UserContext {

    private static final ThreadLocal<LoginUser> HOLDER = new ThreadLocal<>();

    private UserContext() {
    }

    public static void set(LoginUser user) {
        HOLDER.set(user);
    }

    public static @Nullable LoginUser get() {
        return HOLDER.get();
    }

    public static boolean isClinicAdmin() {
        LoginUser actor = get();
        return actor != null && actor.isClinicAdmin();
    }

    public static void clear() {
        HOLDER.remove();
    }

    public static LoginUser require() {
        LoginUser u = HOLDER.get();
        if (u == null) {
            throw new BizException(401, "请先登录");
        }
        return u;
    }

    public static Long requireId() {
        Long id = require().getId();
        if (id == null) {
            throw new BizException(401, "请先登录");
        }
        return id;
    }

    public static Long requireDoctorId() {
        LoginUser u = require();
        Long doctorId = u.getDoctorId();
        if (doctorId == null) {
            throw BizException.forbidden("当前账号未绑定医生身份");
        }
        return doctorId;
    }
}
