FROM maven:3.9-eclipse-temurin-25 AS build
WORKDIR /src
ENV MAVEN_ARGS="-Daether.transport.http.retryHandler.count=8 -Daether.transport.http.retryHandler.interval=5000 -Daether.transport.http.retryHandler.intervalMax=300000 -Dmaven.wagon.http.retryHandler.count=8"
COPY pom.xml lombok.config ./
COPY config ./config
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

FROM eclipse-temurin:25-jre AS layers
WORKDIR /layers
COPY --from=build /src/target/yuzhua-server.jar application.jar
RUN java -Djarmode=tools -jar application.jar extract --layers --destination extracted

FROM eclipse-temurin:25-jre
RUN groupadd --system app \
 && useradd --system --gid app --home-dir /app --no-create-home --shell /usr/sbin/nologin app \
 && apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
      -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold \
 && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/* \
 && java -version
RUN rm -f /usr/bin/pebble /usr/bin/pebble-challtestsrv \
 && test ! -e /usr/bin/pebble
WORKDIR /app
COPY --chown=app:app --from=layers /layers/extracted/dependencies/ ./
COPY --chown=app:app --from=layers /layers/extracted/spring-boot-loader/ ./
COPY --chown=app:app --from=layers /layers/extracted/snapshot-dependencies/ ./
COPY --chown=app:app --from=layers /layers/extracted/application/ ./
COPY --chown=app:app uploads/seed ./uploads/seed
RUN mkdir -p /app/uploads && chown app:app /app/uploads
USER app
ENV TZ=Asia/Shanghai
EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8081/api/actuator/health/readiness || exit 1
ENTRYPOINT ["java", "-jar", "application.jar"]