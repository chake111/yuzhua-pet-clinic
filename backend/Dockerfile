# 构建阶段：不依赖宿主机 Maven
FROM maven:3.9-eclipse-temurin-25 AS build
WORKDIR /src
# Maven 3.9 原生传输读 aether.transport.http.*，wagon 项留给旧传输兜底
ENV MAVEN_ARGS="-Daether.transport.http.retryHandler.count=8 -Daether.transport.http.retryHandler.interval=5000 -Daether.transport.http.retryHandler.intervalMax=300000 -Dmaven.wagon.http.retryHandler.count=8"
COPY pom.xml lombok.config ./
COPY config ./config
# Maven Central 偶发 429，先按可重试方式预热依赖，避免限流打断正式构建
RUN for attempt in 1 2 3; do \
      mvn -B -q dependency:go-offline && exit 0; \
      if [ "$attempt" -lt 3 ]; then \
        echo "Maven 依赖解析失败（第 ${attempt}/3 次），等待后重试"; \
        sleep "$((attempt * 15))"; \
      fi; \
    done; exit 1
RUN mvn -B -q -DskipTests dependency:go-offline
COPY config ./config
COPY src ./src
RUN mvn -B -q -DskipTests package

# 分层提取：COPY 顺序按 Spring Boot 官方文档，从最少变化到最常变化
FROM eclipse-temurin:25-jre AS layers
WORKDIR /layers
COPY --from=build /src/target/yuzhua-server.jar application.jar
RUN java -Djarmode=tools -jar application.jar extract --layers --destination extracted

# 运行时：非 root，装 curl 供 healthcheck 使用
FROM eclipse-temurin:25-jre
RUN groupadd --system app \
 && useradd --system --gid app --home-dir /app --no-create-home --shell /usr/sbin/nologin app \
 && apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
      -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold \
 && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/* \
 && java -version
# 原因: Ubuntu 基础镜像自带 Canonical 的 ACME 测试服务 pebble（不经 deb 交付、无包归属），
# 运行时只跑 java，删除该二进制及其 Go stdlib 漏洞面，并断言确实已不存在
RUN rm -f /usr/bin/pebble /usr/bin/pebble-challtestsrv \
 && test ! -e /usr/bin/pebble
WORKDIR /app
COPY --chown=app:app --from=layers /layers/extracted/dependencies/ ./
COPY --chown=app:app --from=layers /layers/extracted/spring-boot-loader/ ./
COPY --chown=app:app --from=layers /layers/extracted/snapshot-dependencies/ ./
COPY --chown=app:app --from=layers /layers/extracted/application/ ./
# 种子数据里的医生/宠物/症状图片，SQL 中引用 /api/uploads/seed/*.jpg
COPY --chown=app:app uploads/seed ./uploads/seed
# 只给上传目录写权限，避免对整层再 chown 复制一遍
RUN mkdir -p /app/uploads && chown app:app /app/uploads
USER app
ENV TZ=Asia/Shanghai
EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8081/api/actuator/health/readiness || exit 1
ENTRYPOINT ["java", "-jar", "application.jar"]