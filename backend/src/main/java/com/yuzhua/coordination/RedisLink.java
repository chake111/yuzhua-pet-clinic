package com.yuzhua.coordination;

import io.lettuce.core.ClientOptions;
import io.lettuce.core.RedisClient;
import io.lettuce.core.RedisException;
import io.lettuce.core.RedisURI;
import io.lettuce.core.SocketOptions;
import io.lettuce.core.api.StatefulRedisConnection;
import io.lettuce.core.api.sync.RedisCommands;
import io.lettuce.core.pubsub.RedisPubSubAdapter;
import io.lettuce.core.pubsub.StatefulRedisPubSubConnection;
import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Function;

/** 所有 Redis 操作可短路。命令连接与订阅分离，重连期间不排队发送迟到的库存指令。 */
@Slf4j
@Component
public final class RedisLink {
    private static final Duration TIMEOUT = Duration.ofMillis(300);
    private static final Duration RETRY = Duration.ofSeconds(2);
    private final @Nullable RedisClient client;
    private final AtomicBoolean connecting = new AtomicBoolean();
    private volatile @Nullable StatefulRedisConnection<String, String> connection;
    private volatile long retryAt;

    public RedisLink(@Value("${YUZHUA_REDIS_ENABLED:false}") boolean enabled,
                     @Value("${spring.data.redis.host:127.0.0.1}") String host,
                     @Value("${spring.data.redis.port:6379}") int port,
                     @Value("${spring.data.redis.password:}") String password) {
        if (!enabled) {
            client = null;
            return;
        }
        RedisURI.Builder uri = RedisURI.builder().withHost(host).withPort(port).withTimeout(TIMEOUT);
        if (!password.isEmpty()) {
            uri.withPassword(password.toCharArray());
        }
        client = RedisClient.create(uri.build());
        client.setOptions(ClientOptions.builder()
                .socketOptions(SocketOptions.builder().connectTimeout(TIMEOUT).build())
                .disconnectedBehavior(ClientOptions.DisconnectedBehavior.REJECT_COMMANDS).build());
    }

    public boolean enabled() {
        return client != null;
    }

    public <T> @Nullable T execute(Function<RedisCommands<String, String>, @Nullable T> action) {
        if (client == null || retryAt > System.currentTimeMillis()) {
            return null;
        }
        try {
            StatefulRedisConnection<String, String> current = connection;
            if (current == null) {
                current = connect(client);
            }
            return current == null ? null : action.apply(current.sync());
        } catch (RedisException e) {
            retryAt = System.currentTimeMillis() + RETRY.toMillis();
            log.warn("Redis 不可用，切换至本地或数据库路径 {}", e.getClass().getSimpleName());
            return null;
        }
    }

    private @Nullable StatefulRedisConnection<String, String> connect(RedisClient redis) {
        if (!connecting.compareAndSet(false, true)) {
            return null;
        }
        try {
            if (connection == null) {
                connection = redis.connect();
            }
            return connection;
        } finally {
            connecting.set(false);
        }
    }

    public @Nullable StatefulRedisPubSubConnection<String, String> subscribe(
            String channel, RedisPubSubAdapter<String, String> listener) {
        if (client == null) {
            return null;
        }
        StatefulRedisPubSubConnection<String, String> sub = client.connectPubSub();
        try {
            sub.addListener(listener);
            sub.sync().subscribe(channel);
            return sub;
        } catch (RuntimeException failure) {
            sub.close();
            throw failure;
        }
    }

    @PreDestroy
    public void stop() {
        if (client != null) {
            client.shutdown();
        }
    }
}
