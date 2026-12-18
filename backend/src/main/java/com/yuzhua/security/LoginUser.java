package com.yuzhua.security;

import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.jspecify.annotations.Nullable;

import java.time.Instant;

@Data
@NoArgsConstructor
public class LoginUser {

    private @Nullable Long id;
    private @Nullable String username;
    private @Nullable String name;
    private @Nullable String avatar;
    private @Nullable TokenType typ;
    private @Nullable UserRole role;
    private @Nullable Long doctorId;
    private @Nullable Integer tokenVersion;
    private @Nullable Instant expiresAt;

    private long workspaceId = 1;
    private @Nullable Long clinicId;

    public LoginUser(@Nullable Long id, @Nullable String username, @Nullable String name, @Nullable String avatar,
                     @Nullable TokenType typ, @Nullable UserRole role, @Nullable Long doctorId,
                     @Nullable Integer tokenVersion, @Nullable Instant expiresAt) {
        this.id = id;
        this.username = username;
        this.name = name;
        this.avatar = avatar;
        this.typ = typ;
        this.role = role;
        this.doctorId = doctorId;
        this.tokenVersion = tokenVersion;
        this.expiresAt = expiresAt;
    }

    public boolean isPlatformAdmin() {
        return isAdmin() && clinicId == null;
    }

    public boolean isClinicAdmin() {
        return isAdmin() && clinicId != null;
    }

    public boolean isAdmin() {
        return typ == TokenType.ADMIN && role == UserRole.ADMIN;
    }

    public boolean isDoctor() {
        return typ == TokenType.ADMIN && role == UserRole.DOCTOR;
    }

    public boolean isClient() {
        return typ == TokenType.CLIENT;
    }

    public boolean matchesAny(AdminRole... roles) {
        if (typ != TokenType.ADMIN || role == null) {
            return false;
        }
        for (AdminRole allowed : roles) {
            if (allowed.code().equals(role.code())) {
                return true;
            }
        }
        return false;
    }
}
