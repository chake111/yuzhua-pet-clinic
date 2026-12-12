package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.dto.FileUploadDto;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HexFormat;

@Component
@ConditionalOnProperty(name = "yuzhua.storage.enabled", havingValue = "true")
public class SeaweedStore {
    static final int UPLOAD_SECONDS = 300;
    static final int ACCESS_SECONDS = 45;
    private static final int TIMEOUT_SECONDS = 18;
    private static final int STATUS_END = 300;
    private static final int DATE_LENGTH = 8;
    private static final int UNAVAILABLE = 503;
    private static final String ALGORITHM = "AWS4-HMAC-SHA256";
    private static final String REGION = "us-east-1";
    private static final String SCOPE = "/" + REGION + "/s3/aws4_request";
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'")
            .withZone(ZoneOffset.UTC);
    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(TIMEOUT_SECONDS)).version(HttpClient.Version.HTTP_1_1).build();
    private final URI endpoint;
    private final URI origin;
    private final String accessKey;
    private final String secret;

    public SeaweedStore(@Value("${yuzhua.storage.endpoint}") URI endpoint,
                        @Value("${yuzhua.storage.public-origin}") URI origin,
                        @Value("${yuzhua.storage.access-key}") String accessKey,
                        @Value("${yuzhua.storage.secret-key}") String secret) {
        if (endpoint.getHost() == null || origin.getHost() == null || !accessKey.matches("[A-Za-z0-9_-]+")
                || secret.isBlank()) throw new IllegalArgumentException("对象存储配置无效");
        this.endpoint = endpoint;
        this.origin = origin;
        this.accessKey = accessKey;
        this.secret = secret;
    }

    public String uploadUrl(String key) {
        return sign(origin, "PUT", key, UPLOAD_SECONDS, Instant.now());
    }

    public String accessUrl(String key) {
        return sign(origin, "GET", key, ACCESS_SECONDS, Instant.now());
    }

    public byte[] read(String key, String expectedEtag, int size) {
        HttpRequest request = internal("GET", key).header("If-Match", "\"" + expectedEtag + "\"").GET().build();
        HttpResponse<InputStream> response = send(request);
        try (InputStream body = response.body()) {
            requireSuccess(response);
            if (!etag(response).equals(expectedEtag)) throw new BizException("图片版本已变化，请重新上传");
            if (response.headers().firstValueAsLong("content-length").orElse(-1L) != size) {
                throw new BizException("上传图片大小不匹配");
            }
            byte[] bytes = body.readNBytes(FileUploadDto.MAX_BYTES + 1);
            if (bytes.length != size) throw new BizException("上传图片不完整");
            return bytes;
        } catch (IOException e) {
            throw unavailable();
        }
    }

    public String write(String key, String mime, byte[] bytes) {
        HttpRequest request = internal("PUT", key).header("Content-Type", mime)
                .PUT(HttpRequest.BodyPublishers.ofByteArray(bytes)).build();
        return finish(request, true);
    }

    public void delete(String key) {
        finish(internal("DELETE", key).DELETE().build(), false);
    }

    private String finish(HttpRequest request, boolean writing) {
        HttpResponse<InputStream> response = send(request);
        try (InputStream body = response.body()) {
            if (!writing && response.statusCode() == 404) return "";
            requireSuccess(response);
            return writing ? etag(response) : "";
        } catch (IOException e) {
            throw unavailable();
        }
    }

    private HttpRequest.Builder internal(String method, String key) {
        String path = sign(endpoint, method, key, ACCESS_SECONDS, Instant.now());
        return HttpRequest.newBuilder(endpoint.resolve(path)).timeout(Duration.ofSeconds(TIMEOUT_SECONDS));
    }

    private HttpResponse<InputStream> send(HttpRequest request) {
        try {
            return client.send(request, HttpResponse.BodyHandlers.ofInputStream());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException e) {
            throw unavailable();
        }
    }

    private static void requireSuccess(HttpResponse<?> response) {
        if (response.statusCode() < 200 || response.statusCode() >= STATUS_END) throw unavailable();
    }

    private static String etag(HttpResponse<?> response) {
        return response.headers().firstValue("etag").orElseThrow(SeaweedStore::unavailable).replace("\"", "");
    }

    private static BizException unavailable() {
        return new BizException(UNAVAILABLE, "图片存储暂时不可用，请稍后重试");
    }

    // 原因: 对象路径由服务端生成，固定字符集使两层代理、浏览器与 S3 使用完全相同的规范路径。
    String sign(URI server, String method, String key, int seconds, Instant now) {
        if (!key.matches("(tmp|protected)/[1-9][0-9]*/[a-f0-9]{32}")) throw BizException.notFound("图片");
        String path = "/storage/" + key;
        String stamp = TIME.format(now);
        String date = stamp.substring(0, DATE_LENGTH);
        String scope = date + SCOPE;
        String query = "X-Amz-Algorithm=" + ALGORITHM
                + "&X-Amz-Credential=" + accessKey + "%2F" + scope.replace("/", "%2F")
                + "&X-Amz-Date=" + stamp + "&X-Amz-Expires=" + seconds + "&X-Amz-SignedHeaders=host";
        String canonical = method + "\n" + path + "\n" + query + "\nhost:" + server.getRawAuthority()
                + "\n\nhost\nUNSIGNED-PAYLOAD";
        String toSign = ALGORITHM + "\n" + stamp + "\n" + scope + "\n" + sha256(utf8(canonical));
        byte[] dated = hmac(utf8("AWS4" + secret), date);
        byte[] signing = hmac(hmac(hmac(dated, REGION), "s3"), "aws4_request");
        return path + "?" + query + "&X-Amz-Signature=" + HexFormat.of().formatHex(hmac(signing, toSign));
    }

    static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] hmac(byte[] key, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(utf8(data));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] utf8(String value) {
        return value.getBytes(StandardCharsets.UTF_8);
    }
}
