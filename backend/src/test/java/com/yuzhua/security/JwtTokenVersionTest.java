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

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class JwtTokenVersionTest {

    private static final String SECRET = "t1a-test-secret-at-least-32-bytes-long!!";

    private static JwtUtils utils() {
        AppProperties props = new AppProperties();
        props.getJwt().setSecret(SECRET);
        return new JwtUtils(props);
    }

    private static String legacyToken() {
        Instant now = Instant.now();
        return Jwts.builder()
                .subject("7")
                .claim("typ", TokenType.CLIENT.code())
                .claim("role", UserRole.USER.code())
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(3600)))
                .signWith(Keys.hmacShaKeyFor(SECRET.getBytes(StandardCharsets.UTF_8)))
                .compact();
    }

    @Test
    void versionSurvivesSignAndParse() {
        LoginUser user = new LoginUser();
        user.setId(7L);
        user.setTyp(TokenType.CLIENT);
        user.setRole(UserRole.USER);
        user.setTokenVersion(5);

        LoginUser parsed = utils().parse(utils().create(user));
        assertEquals(5, parsed.getTokenVersion());
    }

    @Test
    void legacyTokenWithoutVersionParsesAsNull() {
        assertNull(utils().parse(legacyToken()).getTokenVersion());
    }
}
