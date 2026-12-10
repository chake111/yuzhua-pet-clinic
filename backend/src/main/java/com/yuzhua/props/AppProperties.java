package com.yuzhua.props;

import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Min;
import lombok.Data;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

import java.util.ArrayList;
import java.util.List;

@Data
@Validated
@ConfigurationProperties(prefix = "yuzhua")
public class AppProperties {

    private Jwt jwt = new Jwt();
    @Valid
    private Upload upload = new Upload();
    @Valid
    private Scheduler scheduler = new Scheduler();
    @Valid
    private Observability observability = new Observability();
    @Valid
    private Security security = new Security();

    private int payTimeoutMinutes = 30;

    @Data
    public static class Jwt {
        private @Nullable String secret;
        private long expireSeconds = 604800;
        private String header = "Authorization";
        private String prefix = "Bearer ";
    }

    @Data
    public static class Upload {
        private String dir = "./uploads";
        private String urlPrefix = "/api/uploads";
        private long maxSizeBytes = 5 * 1024 * 1024;
        @Min(0)
        private long minFreeBytes = 512L * 1024 * 1024;
    }

    @Data
    public static class Scheduler {
        @Min(value = 1, message = "定时任务租约有效期必须大于 0 秒")
        private long leaseSeconds = 300;
    }

    @Data
    public static class Observability {
        @Min(value = 0, message = "慢 SQL 阈值不能为负数")
        private long slowSqlThresholdMs = 200;
    }

    @Data
    public static class Security {
        private List<String> allowedOrigins = new ArrayList<>();

        @AssertTrue(message = "yuzhua.security.allowed-origins 不能包含通配符、空白、非 http(s) 前缀或尾斜杠")
        public boolean isAllowedOriginsValid() {
            for (String origin : allowedOrigins) {
                if (origin == null || origin.isBlank() || origin.contains("*")) {
                    return false;
                }
                boolean hasHttpPrefix = origin.startsWith("http://") || origin.startsWith("https://");
                if (!hasHttpPrefix || origin.endsWith("/")) {
                    return false;
                }
            }
            return true;
        }
    }
}
