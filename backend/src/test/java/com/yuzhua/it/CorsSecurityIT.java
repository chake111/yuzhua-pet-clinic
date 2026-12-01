package com.yuzhua.it;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.TestPropertySource;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;

@TestPropertySource(properties = "yuzhua.security.allowed-origins=https://partner.example.com")
class CorsSecurityIT extends MySqlITSupport {

    @LocalServerPort
    private int port;

    private final HttpClient http = HttpClient.newHttpClient();

    @Test
    void enforcesSameOriginForwardedProtoAllowlistAndDropsAllowCredentials() throws Exception {
        String loginJson = "{\"username\":\"ituser\",\"password\":\"123456\"}";
        URI loginUri = URI.create("http://127.0.0.1:" + port + "/api/client/auth/login");

        HttpResponse<String> noOrigin = http.send(HttpRequest.newBuilder(loginUri)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(loginJson))
                .build(), HttpResponse.BodyHandlers.ofString());
        assertThat(noOrigin.statusCode()).isEqualTo(200);
        assertThat(noOrigin.headers().firstValue("Access-Control-Allow-Credentials")).isEmpty();

        HttpResponse<String> forwardedSameOrigin = http.send(HttpRequest.newBuilder(loginUri)
                .header("Content-Type", "application/json")
                .header("Origin", "https://yuzhua-petclinic.top")
                .header("X-Forwarded-Proto", "https")
                .header("X-Forwarded-Host", "yuzhua-petclinic.top")
                .header("X-Forwarded-Port", "443")
                .POST(HttpRequest.BodyPublishers.ofString(loginJson))
                .build(), HttpResponse.BodyHandlers.ofString());
        assertThat(forwardedSameOrigin.statusCode()).isEqualTo(200);
        assertThat(forwardedSameOrigin.headers().firstValue("Access-Control-Allow-Credentials")).isEmpty();

        HttpResponse<String> composePortSameOrigin = http.send(HttpRequest.newBuilder(loginUri)
                .header("Content-Type", "application/json")
                .header("Origin", "http://127.0.0.1:8088")
                .header("X-Forwarded-Proto", "http")
                .header("X-Forwarded-Host", "127.0.0.1")
                .header("X-Forwarded-Port", "8088")
                .POST(HttpRequest.BodyPublishers.ofString(loginJson))
                .build(), HttpResponse.BodyHandlers.ofString());
        assertThat(composePortSameOrigin.statusCode()).isEqualTo(200);
        assertThat(composePortSameOrigin.headers().firstValue("Access-Control-Allow-Credentials")).isEmpty();

        HttpResponse<String> mismatchPort = http.send(HttpRequest.newBuilder(loginUri)
                .header("Content-Type", "application/json")
                .header("Origin", "http://127.0.0.1:9999")
                .header("X-Forwarded-Proto", "http")
                .header("X-Forwarded-Host", "127.0.0.1")
                .header("X-Forwarded-Port", "8088")
                .POST(HttpRequest.BodyPublishers.ofString(loginJson))
                .build(), HttpResponse.BodyHandlers.ofString());
        assertThat(mismatchPort.statusCode()).isEqualTo(403);
        assertThat(mismatchPort.headers().firstValue("Access-Control-Allow-Credentials")).isEmpty();

        HttpResponse<String> whitelistedCrossOrigin = http.send(HttpRequest.newBuilder(loginUri)
                .header("Content-Type", "application/json")
                .header("Origin", "https://partner.example.com")
                .POST(HttpRequest.BodyPublishers.ofString(loginJson))
                .build(), HttpResponse.BodyHandlers.ofString());
        assertThat(whitelistedCrossOrigin.statusCode()).isEqualTo(200);
        assertThat(whitelistedCrossOrigin.headers().firstValue("Access-Control-Allow-Origin"))
                .contains("https://partner.example.com");
        assertThat(whitelistedCrossOrigin.headers().firstValue("Access-Control-Allow-Credentials")).isEmpty();

        HttpResponse<String> evilPreflight = http.send(HttpRequest.newBuilder(loginUri)
                .header("Origin", "https://evil.example.com")
                .header("Access-Control-Request-Method", "POST")
                .method("OPTIONS", HttpRequest.BodyPublishers.noBody())
                .build(), HttpResponse.BodyHandlers.ofString());
        assertThat(evilPreflight.statusCode()).isEqualTo(403);
        assertThat(evilPreflight.headers().firstValue("Access-Control-Allow-Credentials")).isEmpty();

        HttpResponse<String> evilPost = http.send(HttpRequest.newBuilder(loginUri)
                .header("Content-Type", "application/json")
                .header("Origin", "https://evil.example.com")
                .POST(HttpRequest.BodyPublishers.ofString(loginJson))
                .build(), HttpResponse.BodyHandlers.ofString());
        assertThat(evilPost.statusCode()).isEqualTo(403);
        assertThat(evilPost.headers().firstValue("Access-Control-Allow-Credentials")).isEmpty();
    }
}
