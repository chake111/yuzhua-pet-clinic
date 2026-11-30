package com.yuzhua.security;

import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.props.AppProperties;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class JwtUtilsTest {

    private static final String SECRET_32 = "0123456789abcdef0123456789abcdef";
    private static final String SECRET_31 = "0123456789abcdef0123456789abcde";
    private static final long EXPIRE_SECONDS = 7200L;
    private static final long PAST_SECONDS = 60L;
    private static final long USER_ID = 42L;
    private static final long DOCTOR_ID = 9L;
    private static final int TOKEN_VERSION = 3;

    private static JwtUtils utils(String secret) {
        AppProperties props = new AppProperties();
        props.getJwt().setSecret(secret);
        props.getJwt().setExpireSeconds(EXPIRE_SECONDS);
        return new JwtUtils(props);
    }

    @Test
    void createAndParseRoundTripAllClaims() {
        JwtUtils jwt = utils(SECRET_32);
        LoginUser input = new LoginUser(
                USER_ID, "alice", "Alice", "/avatar.png",
                TokenType.ADMIN, UserRole.DOCTOR, DOCTOR_ID, TOKEN_VERSION, null);

        String token = jwt.create(input);
        LoginUser parsed = jwt.parse(token);

        assertThat(parsed).isNotNull();
        assertThat(parsed.getId()).isEqualTo(USER_ID);
        assertThat(parsed.getTyp()).isEqualTo(TokenType.ADMIN);
        assertThat(parsed.getRole()).isEqualTo(UserRole.DOCTOR);
        assertThat(parsed.getName()).isEqualTo("Alice");
        assertThat(parsed.getAvatar()).isEqualTo("/avatar.png");
        assertThat(parsed.getDoctorId()).isEqualTo(DOCTOR_ID);
        assertThat(parsed.getTokenVersion()).isEqualTo(TOKEN_VERSION);
        assertThat(parsed.getExpiresAt()).isAfter(Instant.now());
    }

    @Test
    void createAndParseHandleNullOptionalClaims() {
        JwtUtils jwt = utils(SECRET_32);
        LoginUser minimal = new LoginUser();
        minimal.setId(USER_ID);

        String token = jwt.create(minimal);
        LoginUser parsed = jwt.parse(token);

        assertThat(parsed).isNotNull();
        assertThat(parsed.getId()).isEqualTo(USER_ID);
        assertThat(parsed.getTyp()).isNull();
        assertThat(parsed.getRole()).isNull();
        assertThat(parsed.getName()).isNull();
        assertThat(parsed.getAvatar()).isNull();
        assertThat(parsed.getDoctorId()).isNull();
        assertThat(parsed.getTokenVersion()).isNull();
    }

    @Test
    void keyValidationRejectsMissingAndShortSecretDuringCreateAndParse() {
        LoginUser user = new LoginUser();
        user.setId(1L);

        assertThatThrownBy(() -> utils(null).create(user))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("未配置");
        assertThatThrownBy(() -> utils(SECRET_31).create(user))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("32");
        assertThatThrownBy(() -> utils(SECRET_31).parse("abc.def.ghi"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("32");
    }

    @Test
    void parseRejectsBlankMissingExpExpiredAndMalformedTokens() {
        JwtUtils jwt = utils(SECRET_32);
        byte[] keyBytes = SECRET_32.getBytes(StandardCharsets.UTF_8);

        assertThat(jwt.parse(null)).isNull();
        assertThat(jwt.parse("   ")).isNull();
        assertThat(jwt.parse("not-a-jwt")).isNull();

        String noExp = Jwts.builder()
                .subject("1")
                .signWith(Keys.hmacShaKeyFor(keyBytes))
                .compact();
        assertThat(jwt.parse(noExp)).isNull();

        String expired = Jwts.builder()
                .subject("1")
                .expiration(Date.from(Instant.now().minusSeconds(PAST_SECONDS)))
                .signWith(Keys.hmacShaKeyFor(keyBytes))
                .compact();
        assertThat(jwt.parse(expired)).isNull();

        String badSub = Jwts.builder()
                .subject("not-a-number")
                .expiration(Date.from(Instant.now().plusSeconds(EXPIRE_SECONDS)))
                .signWith(Keys.hmacShaKeyFor(keyBytes))
                .compact();
        assertThat(jwt.parse(badSub)).isNull();
    }

    @Test
    void stripHandlesNullBlankPrefixedAndUnprefixedHeaders() {
        JwtUtils jwt = utils(SECRET_32);

        assertThat(jwt.strip(null)).isNull();
        assertThat(jwt.strip("   ")).isNull();
        assertThat(jwt.strip("Bearer  tok-123  ")).isEqualTo("tok-123");
        assertThat(jwt.strip("  tok-456  ")).isEqualTo("tok-456");
    }
}
