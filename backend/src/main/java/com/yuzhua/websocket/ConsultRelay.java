package com.yuzhua.websocket;

import com.yuzhua.consult.ws.ConsultWsServerFrame;
import com.yuzhua.coordination.RedisLink;
import com.yuzhua.coordination.RedisPresence;
import com.yuzhua.coordination.RedisPresence.Action;
import com.yuzhua.entity.ConsultMessage;
import com.yuzhua.mapper.ConsultMessageMapper;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.LoginUser;
import com.yuzhua.vo.ConsultMessageVo;
import com.yuzhua.websocket.ConsultSocketRegistry.Conn;
import io.lettuce.core.pubsub.RedisPubSubAdapter;
import io.lettuce.core.pubsub.StatefulRedisPubSubConnection;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/** 只接收问诊事件。订阅恢复时让使用中的房间重新鉴权并通过原有 HISTORY 协议补查 MySQL。 */
@Slf4j
@Component
@RequiredArgsConstructor
class ConsultRelay extends RedisPubSubAdapter<String, String> {
    private static final String TOPIC = "yz:ws:consult:v1";
    private static final int RETRY_SECONDS = 5;
    private final String node = UUID.randomUUID().toString();
    private final RedisLink redis;
    private final RedisPresence presence;
    private final ConsultSocketRegistry registry;
    private final ObjectProvider<ConsultPush> push;
    private final ConsultMessageMapper messages;
    private final ObjectMapper json;
    private final ScheduledExecutorService inbound = Executors.newSingleThreadScheduledExecutor(
            Thread.ofPlatform().daemon().name("consult-relay").factory());
    private volatile @Nullable StatefulRedisPubSubConnection<String, String> subscription;

    record Event(String origin, long workspace, @Nullable Long room, @Nullable String key,
                 @Nullable String replaced, @Nullable ConsultWsServerFrame frame) {}

    @PostConstruct
    void start() {
        if (redis.enabled()) {
            var ignored = inbound.scheduleWithFixedDelay(this::subscribeIfNeeded, 0, RETRY_SECONDS, TimeUnit.SECONDS);
        }
    }

    private void subscribeIfNeeded() {
        if (subscription == null) {
            try {
                subscription = redis.subscribe(TOPIC, this);
            } catch (RuntimeException failure) {
                log.warn("问诊暂用本节点投递，将重试 Redis 订阅 {}", failure.getClass().getSimpleName());
            }
        }
    }

    @PreDestroy
    void stop() {
        inbound.shutdownNow();
        if (subscription != null) {
            subscription.close();
        }
    }

    @Override
    public void subscribed(String channel, long count) {
        if (TOPIC.equals(channel)) {
            inbound.execute(() -> {
                for (Conn c : registry.snapshot()) {
                    if (!c.getRooms().isEmpty()) {
                        close(c, CloseStatus.GOING_AWAY.withReason("resync"));
                    }
                }
            });
        }
    }

    @Override
    public void message(String channel, String message) {
        if (TOPIC.equals(channel)) {
            inbound.execute(() -> {
                try {
                    receive(json.readValue(message, Event.class));
                } catch (RuntimeException failure) {
                    log.warn("问诊事件重验失败 {}", failure.getClass().getSimpleName());
                } finally {
                    ClinicContext.clear();
                }
            });
        }
    }

    void receive(Event event) {
        if (node.equals(event.origin()) || event.workspace() <= 0) {
            return;
        }
        String generation = event.replaced();
        if (generation != null && event.key() != null) {
            Conn c = registry.find(event.key());
            if (c != null && c.getUser().getWorkspaceId() == event.workspace() && generation.equals(c.getGeneration())) {
                close(c, CloseStatus.NORMAL.withReason("replaced"));
            }
            return;
        }
        Long room = event.room();
        ConsultWsServerFrame frame = event.frame();
        if (frame == null || room == null) {
            return;
        }
        ClinicContext.set(event.workspace(), null);
        if (visible(room, frame)) {
            push.getObject().receive(room, frame, event.key());
        }
    }

    private boolean visible(Long room, ConsultWsServerFrame frame) {
        return switch (frame) {
            case ConsultWsServerFrame.MsgFrame msg -> visibleMessage(room, msg.message());
            case ConsultWsServerFrame.MessageVisibilityFrame change -> room.equals(change.sessionId())
                    && (change.message() == null || visibleMessage(room, change.message()));
            case ConsultWsServerFrame.SessionFrame state -> room.equals(state.sessionId())
                    && (state.message() == null || visibleMessage(room, state.message()));
            case ConsultWsServerFrame.ModerationFrame mod -> room.equals(mod.sessionId());
            case ConsultWsServerFrame.PresenceFrame online -> room.equals(online.sessionId());
            case ConsultWsServerFrame.ReadReceiptFrame read -> room.equals(read.sessionId());
            default -> false;
        };
    }

    private boolean visibleMessage(Long room, ConsultMessageVo message) {
        ConsultMessage row = messages.selectById(message.id());
        return row != null && room.equals(message.sessionId()) && room.equals(row.getSessionId())
                && Objects.equals(row.getHidden(), ConsultMessage.HIDE_NO)
                && message.msgType() == row.getMsgType() && message.content().equals(row.getContent());
    }

    void publish(Long room, ConsultWsServerFrame frame, @Nullable String except) {
        publish(new Event(node, ClinicContext.workspaceId(), room, except, null, frame));
    }

    private void publish(Event event) {
        try {
            redis.execute(cmd -> cmd.publish(TOPIC, json.writeValueAsString(event)));
        } catch (RuntimeException failure) {
            log.warn("问诊消息已保存，跨节点投递暂不可用 {}", failure.getClass().getSimpleName());
        }
    }

    boolean lease(Conn c, Action action) {
        LoginUser u = c.getUser();
        String old = presence.update(u.getWorkspaceId(), c.getKey(), c.getGeneration(),
                u.isDoctor() ? u.getDoctorId() : null, action);
        if (old == null || old.isEmpty()) {
            return true;
        }
        if ("expired".equals(old)) {
            if (action == Action.TOUCH) {
                close(c, CloseStatus.GOING_AWAY.withReason("resync"));
            }
            return false;
        }
        if ("stale".equals(old)) {
            if (action == Action.TOUCH) {
                close(c, CloseStatus.NORMAL.withReason("replaced"));
            }
            return false;
        }
        if (action == Action.OPEN && !old.equals(c.getGeneration())) {
            publish(new Event(node, u.getWorkspaceId(), null, c.getKey(), old, null));
        }
        return true;
    }

    boolean doctorConnected(@Nullable Long doctorId, boolean local) {
        var ids = presence.onlineDoctors(ClinicContext.workspaceId());
        return ids == null || doctorId == null ? local : ids.contains(doctorId);
    }

    private static void close(Conn c, CloseStatus status) {
        WebSocketSession ws = c.getWs();
        if (ws != null && ws.isOpen()) {
            try {
                ws.close(status);
            } catch (IOException e) {
                log.debug("旧连接关闭失败 {}", ws.getId());
            }
        }
    }
}
