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

/**
 * 统一的出站发送入口。REST 侧（接诊/结束）与 WebSocket 处理器都从这里写帧。
 *
 * 契约动机: 避免广播未提交或回滚的状态——对端收到 SESSION 帧会立刻回查会话，提交前推送
 * 会让它读到尚未提交的旧状态，回滚后广播更是谎报"已结束"。所以有事务时注册 afterCommit，
 * 提交成功才真正发送；单个连接写失败只记 debug，通知失败不能推翻已完成的业务操作。
 *
 * 异步广播的每个接收方写出前都经过 {@link ConsultDeliveryGuard}：账号失效直接关闭连接（不先回错误帧，
 * 否则"写错误帧 → 校验失败 → 再写错误帧"会递归）；会话准入失败只丢当前帧并清退该房间。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ConsultPush implements ConsultPushGateway {

    private final ConsultSocketRegistry registry;
    private final ConsultDeliveryGuard guard;
    private final ObjectMapper objectMapper;
    @org.springframework.beans.factory.annotation.Autowired
    private @Nullable ConsultRelay relay;

    /** 业务广播：事务提交后向会话房间内的当事人发送 */
    @Override
    public void push(Long sessionId, ConsultWsServerFrame payload) {
        afterCommit(() -> {
            forward(sessionId, payload, null);
            sendNow(sessionId, payload);
        });
    }

    /**
     * 处置通知：事务提交后先向原订阅连接发送 MODERATION，随后无条件清退该房间订阅。
     * 清退放在 finally，单条连接发送异常也要完成，否则处置后的正文仍可能被投递。
     */
    @Override
    public void pushModeration(Long sessionId, ConsultWsServerFrame.ModerationFrame payload) {
        afterCommit(() -> {
            forward(sessionId, payload, null);
            receive(sessionId, payload, null);
        });
    }

    /**
     * 向单条连接发送帧：{@code sessionId == null} 时转交 {@link #sendControl} 仅核验账号状态；
     * 非空时经 {@code guard.checkBusiness} 核验账号、成员归属与未处置状态后再下发业务帧（HISTORY / MSG / ACK / READ / PRESENCE）。
     */
    public void send(Conn conn, @Nullable Long sessionId, ConsultWsServerFrame payload) {
        if (sessionId == null) {
            sendControl(conn, payload);
            return;
        }
        deliver(conn, sessionId, payload, true);
    }

    /** 单条连接的控制帧（READY / PONG / 普通 ERROR）：只核对账号与令牌 */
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

    // 原因: 仅用于同步回复当前已核验的入站连接。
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
