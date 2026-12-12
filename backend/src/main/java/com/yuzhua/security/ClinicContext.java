package com.yuzhua.security;

import org.jspecify.annotations.Nullable;

/** Server-resolved scope. Unscoped jobs use the original, non-demo workspace. */
public final class ClinicContext {
    private static final ThreadLocal<Scope> CURRENT = new ThreadLocal<>();
    private record Scope(long workspace, @Nullable Long clinic) {}

    private ClinicContext() {}

    public static long workspaceId() {
        Scope s = CURRENT.get();
        return s == null ? 1L : s.workspace();
    }

    public static @Nullable Long clinicId() {
        Scope s = CURRENT.get();
        return s == null ? null : s.clinic();
    }

    public static void set(long workspace, @Nullable Long clinic) {
        if (workspace < 1 || (clinic != null && clinic < 1)) {
            throw new IllegalArgumentException("无效的业务范围");
        }
        CURRENT.set(new Scope(workspace, clinic));
    }

    public static void clear() {
        CURRENT.remove();
    }
}
