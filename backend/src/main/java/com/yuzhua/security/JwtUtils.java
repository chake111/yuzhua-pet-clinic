package com.yuzhua.security;

import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.props.AppProperties;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.Set;

@Slf4j
@Component
@RequiredArgsConstructor
public class JwtUtils {

    private static final String CLAIM_TYP = "typ";
    private static final String CLAIM_ROLE = "role";
    private static final String CLAIM_NAME = "name";
    private static final String CLAIM_AVATAR = "avatar";
    private static final String CLAIM_DOCTOR_ID = "doctorId";
    private static final String CLAIM_VER = "ver";
    private static final long SHOWCASE_SECONDS = 1800;
    private static final int MIN_SECRET_BYTES = 32;

    private static final Set<String> RETIRED_DEFAULTS = Set.of(
            "pet-clinic-hs256-secret-please-change-in-production-2026",
            "pet-clinic-default-dev-secret-key-change-me");

    private final AppProperties props;

    @PostConstruct
    void validateSecret() {
        String secret = props.getJwt().getSecret();
        if (secret == null || secret.isBlank()) {
            throw new IllegalStateException(
                    "yuzhua.jwt.secret 未配置：请生成随机密钥并通过环境变量 JWT_SECRET 注入（不少于 32 字节）");
        }
        if (RETIRED_DEFAULTS.contains(secret.trim())) {
            throw new IllegalStateException(
                    "yuzhua.jwt.secret 仍是仓库内置的示例密钥：该密钥已公开，必须更换后再启动");
        }
        int length = secret.getBytes(StandardCharsets.UTF_8).length;
        if (length < MIN_SECRET_BYTES) {
            throw new IllegalStateException(
                    "yuzhua.jwt.secret 长度不足：当前 " + length + " 字节，至少需要 32 字节");
        }
    }

    private SecretKey key() {
        String secret = props.getJwt().getSecret();
        if (secret == null) {
            throw new IllegalStateException("yuzhua.jwt.secret 未配置");
        }
        byte[] raw = secret.getBytes(StandardCharsets.UTF_8);
        if (raw.length < MIN_SECRET_BYTES) {
            throw new IllegalStateException("yuzhua.jwt.secret 长度必须不小于 32 字节");
        }
        return Keys.hmacShaKeyFor(raw);
    }

    public String create(LoginUser u) {
        Instant now = Instant.now();
        var builder = Jwts.builder()
                .subject(String.valueOf(u.getId()))
                .claim("wid", u.getWorkspaceId())
                .claim("cid", u.getClinicId())
                .claim(CLAIM_TYP, u.getTyp() == null ? null : u.getTyp().code())
                .claim(CLAIM_ROLE, u.getRole() == null ? null : u.getRole().code())
                .claim(CLAIM_NAME, u.getName())
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(u.getWorkspaceId() == 1L ? props.getJwt().getExpireSeconds()
                        : Math.min(SHOWCASE_SECONDS, props.getJwt().getExpireSeconds()))))
                .signWith(key());
        if (u.getAvatar() != null) {
            builder.claim(CLAIM_AVATAR, u.getAvatar());
        }
        if (u.getDoctorId() != null) {
            builder.claim(CLAIM_DOCTOR_ID, u.getDoctorId());
        }
        if (u.getTokenVersion() != null) {
            builder.claim(CLAIM_VER, u.getTokenVersion());
        }
        return builder.compact();
    }

    public @Nullable LoginUser parse(@Nullable String token) {
        if (token == null || token.isBlank()) {
            return null;
        }
        try {
            Claims c = Jwts.parser().verifyWith(key()).build()
                    .parseSignedClaims(token).getPayload();
            if (c.getExpiration() == null) {
                return null;
            }
            LoginUser u = new LoginUser();
            Number workspace = c.get("wid", Number.class);
            Number clinic = c.get("cid", Number.class);
            u.setWorkspaceId(workspace == null ? 1L : workspace.longValue());
            u.setClinicId(clinic == null ? null : clinic.longValue());
            u.setExpiresAt(c.getExpiration().toInstant());
            u.setId(Long.valueOf(c.getSubject()));
            String typRaw = c.get(CLAIM_TYP, String.class);
            String roleRaw = c.get(CLAIM_ROLE, String.class);
            u.setTyp(typRaw == null ? null : TokenType.fromCode(typRaw));
            u.setRole(roleRaw == null ? null : UserRole.fromCode(roleRaw));
            u.setName(c.get(CLAIM_NAME, String.class));
            u.setAvatar(c.get(CLAIM_AVATAR, String.class));
            Number did = c.get(CLAIM_DOCTOR_ID, Number.class);
            u.setDoctorId(did == null ? null : did.longValue());
            Number ver = c.get(CLAIM_VER, Number.class);
            u.setTokenVersion(ver == null ? null : ver.intValue());
            return u;
        } catch (JwtException | IllegalArgumentException e) {
            log.debug("token 解析失败: {}", e.getMessage());
            return null;
        }
    }

    public @Nullable String strip(@Nullable String header) {
        if (header == null || header.isBlank()) {
            return null;
        }
        String prefix = props.getJwt().getPrefix();
        return header.startsWith(prefix) ? header.substring(prefix.length()).trim() : header.trim();
    }
}
