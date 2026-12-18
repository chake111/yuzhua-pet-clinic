package com.yuzhua.websocket;

import tools.jackson.databind.ObjectMapper;
import com.yuzhua.consult.ws.ConsultPushGateway;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.LoginUser;
import com.yuzhua.consult.ws.ConsultWsServerFrame;
import com.yuzhua.websocket.ConsultDeliveryGuard.Decision;
import com.yuzhua.websocket.ConsultSocketRegistry.Conn;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

import java.util.List;

@Slf4j
@Component
@RequiredArgsConstructor
public class ConsultPush implements ConsultPushGateway {

    private final ConsultSocketRegistry registry;
    private final ConsultDeliveryGuard guard;
    private final ObjectMapper objectMapper;
    @org.springframework.beans.factory.annotation.Autowired
    private @Nullable ConsultRelay relay;

    @Override
    public void push(Long sessionId, ConsultWsServerFrame payload) {
        afterCommit(() -> {
            forward(sessionId, payload, null);
            sendNow(sessionId, payload);
        });
    }

    @Override
    public void pushModeration(Long sessionId, ConsultWsServerFrame.ModerationFrame payload) {
        afterCommit(() -> {
            forward(sessionId, payload, null);
            receive(sessionId, payload, null);
        });
    }

    public void send(Conn conn, @Nullable Long sessionId, ConsultWsServerFrame payload) {
        if (sessionId == null) {
            sendControl(conn, payload);
            return;
        }
        deliver(conn, sessionId, payload, true);
    }

    public void sendControl(Conn conn, ConsultWsServerFrame payload) {
        if (conn.getWs() == null) {
            return;
        }
        if (guard.checkAccount(conn.getUser()) == Decision.ACCOUNT_INVALID) {
            closeForAccount(conn);
            return;
        }
        write(conn, payload);
    }

    void sendVerified(Conn conn, ConsultWsServerFrame payload) {
        write(conn, payload);
    }

    private void afterCommit(Runnable action) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    action.run();
                }
            });
        } else {
            action.run();
        }
    }

    void forward(Long room, ConsultWsServerFrame frame, @Nullable String except) {
        if (relay != null) {
            relay.publish(room, frame, except);
        }
    }

    void receive(Long room, ConsultWsServerFrame payload, @Nullable String except) {
        List<Conn> targets = registry.inRoom(room);
        boolean moderation = payload instanceof ConsultWsServerFrame.ModerationFrame;
        for (Conn c : targets) {
            if (c.getUser().getWorkspaceId() != ClinicContext.workspaceId() || c.getKey().equals(except)) {
                continue;
            }
            try {
                deliver(c, room, payload, !moderation);
            } catch (org.springframework.dao.DataAccessException failure) {
                log.warn("问诊接收方资格校验失败 sessionId={}", room);
            } finally {
                if (moderation) {
                    registry.leaveRoom(c, room);
                }
            }
        }
    }

    private void sendNow(Long sessionId, ConsultWsServerFrame payload) {
        for (Conn c : registry.inRoom(sessionId)) {
            deliver(c, sessionId, payload, true);
        }
    }

    private void deliver(Conn conn, Long sessionId, ConsultWsServerFrame payload, boolean requireNormalModeration) {
        if (conn.getWs() == null) {
            return;
        }
        LoginUser u = conn.getUser();
        long workspace = ClinicContext.workspaceId();
        Long clinic = ClinicContext.clinicId();
        if (workspace != u.getWorkspaceId()) {
            return;
        }
        try {
            ClinicContext.set(workspace, u.getClinicId());
            verifiedDelivery(conn, sessionId, payload, requireNormalModeration);
        } finally {
            ClinicContext.set(workspace, clinic);
        }
    }

    private void verifiedDelivery(Conn conn, Long sessionId, ConsultWsServerFrame payload,
                                  boolean requireNormalModeration) {
        Decision decision = requireNormalModeration
                ? guard.checkBusiness(conn.getUser(), sessionId)
                : guard.checkParticipant(conn.getUser(), sessionId);
        if (decision == Decision.ACCOUNT_INVALID) {
            closeForAccount(conn);
            return;
        }
        if (decision == Decision.SESSION_DENIED) {
            registry.leaveRoom(conn, sessionId);
            return;
        }
        write(conn, payload);
    }

    private void write(Conn conn, ConsultWsServerFrame payload) {
        WebSocketSession ws = conn.getWs();
        if (ws == null) {
            return;
        }
        try {
            ws.sendMessage(new TextMessage(objectMapper.writeValueAsString(payload)));
        } catch (Exception e) {
            log.debug("会话帧下发失败 key={} err={}", conn.getKey(), e.getMessage());
        }
    }

    private void closeForAccount(Conn conn) {
        WebSocketSession ws = conn.getWs();
        if (ws == null) {
            return;
        }
        try {
            ws.close(CloseStatus.POLICY_VIOLATION.withReason("account disabled"));
        } catch (Exception e) {
            log.debug("关闭失效账号连接失败 key={} err={}", conn.getKey(), e.getMessage());
        }
    }
}
