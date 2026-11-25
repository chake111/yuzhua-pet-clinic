package com.yuzhua.websocket;

import com.yuzhua.common.BizException;
import com.yuzhua.consult.ws.ConsultWsClientFrame;
import com.yuzhua.consult.ws.ConsultWsServerFrame;
import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.ConsultSenderRole;
import com.yuzhua.security.AccountGuard;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.security.WsHandshakeInterceptor;
import com.yuzhua.service.ConsultService;
import com.yuzhua.vo.ConsultMessageVo;
import com.yuzhua.websocket.ConsultSocketRegistry.Conn;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

import java.io.IOException;
import java.util.List;
import java.util.Locale;
import java.util.Objects;

/**
 * 图文问诊的 WebSocket 端点。
 *
 * 协议统一使用 {@code {type: ...}} JSON 密封帧信封（四类上行 / 十一类下行）：
 *   上行（本端点处理）：SUBSCRIBE / CHAT / READ / PING；
 *   本端点下发下行：READY / HISTORY / MSG / ACK / READ / PRESENCE / ERROR / PONG；
 *   经 {@link ConsultPush} 下发下行：SESSION / MESSAGE_VISIBILITY / MODERATION。
 * 消息先落库再推送：连接仅作实时通道，重连后靠 SUBSCRIBE 拉取 DB 历史补齐，
 * 且 SUBSCRIBE 只补历史不标已读，已读仅由显式 READ 帧触发。
 * 握手与消息线程不受 MVC {@code HandlerInterceptor} 管辖，入口经 {@code runAs} 注入并在 finally 清理 {@link UserContext}。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ConsultWebSocketHandler extends TextWebSocketHandler {

    public static final String ATTR_CONN = "wsConn";

    private static final int WS_SEND_TIME_LIMIT_MS = 5000;
    private static final int WS_BUFFER_SIZE_BYTES = 256 * 1024;
    private static final int RECENT_HISTORY_LIMIT = 20;

    private final ConsultService consultService;
    private final ConsultSocketRegistry registry;
    private final ConsultPush consultPush;
    private final ObjectMapper objectMapper;
    private final AccountGuard accountGuard;

    /**
     * 建连初始化：前置要求 {@link WsHandshakeInterceptor} 已完成鉴权并写入登录态；
     * 以 5s/256KB {@code ConcurrentWebSocketSessionDecorator} 串行化并发写帧、顶替同账号旧连接、
     * 标记医生上线并下发 READY，若握手属性含会话编号则自动订阅（均在 {@code UserContext} 边界内执行）。
     */
    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        LoginUser user = user(session);
        // 原因: 同账号可能同时收到广播与回执写帧，用串行化包装避免 WebSocket 并发写异常
        Conn conn = new Conn(ConsultSocketRegistry.keyOf(user), user,
                new ConcurrentWebSocketSessionDecorator(session, WS_SEND_TIME_LIMIT_MS, WS_BUFFER_SIZE_BYTES));
        session.getAttributes().put(ATTR_CONN, conn);

        Conn stale = registry.open(conn);
        if (stale != null) {
            closeQuietly(stale);
        }
        runAs(user, () -> {
            Long doctorId = user.getDoctorId();
            if (user.isDoctor() && doctorId != null) {
                consultService.markDoctorOnline(doctorId, true);
            }
            writeControl(conn, new ConsultWsServerFrame.ReadyFrame(String.valueOf(user.getName())));
            Object sid = session.getAttributes().get(WsHandshakeInterceptor.ATTR_SESSION_ID);
            if (sid instanceof Long id) {
                subscribe(conn, id);
            }
        });
    }

    /** 入站文本帧总入口：先经 AccountGuard 核验账号状态，再按 JsonNode 归一化并反序列化密封帧穷尽分发。 */
    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) {
        Conn conn = conn(session);
        if (conn == null) {
            return;
        }
        if (!accountGuard.active(conn.getUser())) {
            err(conn, "账号状态或权限已变化，请重新登录");
            WebSocketSession ws = conn.getWs();
            if (ws != null) {
                try {
                    ws.close(CloseStatus.POLICY_VIOLATION.withReason("account disabled"));
                } catch (IOException e) {
                    log.debug("关闭停用账号连接失败 key={}", conn.getKey());
                }
            }
            return;
        }
        ConsultWsClientFrame frame = parseInboundFrame(conn, message.getPayload());
        if (frame == null) {
            return;
        }
        runAs(conn.getUser(), () -> dispatch(conn, frame));
    }

    private @Nullable ConsultWsClientFrame parseInboundFrame(Conn conn, String payload) {
        JsonNode root;
        try {
            root = objectMapper.readTree(payload);
        } catch (Exception e) {
            writeControl(conn, new ConsultWsServerFrame.ErrorFrame("消息格式无效", null));
            return null;
        }
        if (!(root instanceof ObjectNode rawObj)) {
            writeControl(conn, new ConsultWsServerFrame.ErrorFrame("消息格式无效", null));
            return null;
        }
        ObjectNode obj = rawObj.deepCopy();
        String requestId = textOf(obj.get("requestId"));
        String rawType = textOf(obj.get("type"));
        String upperType = rawType == null ? "" : rawType.trim().toUpperCase(Locale.ROOT);
        obj.put("type", upperType);
        if (requiresSessionId(upperType)) {
            Long sid = asLong(obj.get("sessionId"));
            if (sid == null) {
                writeControl(conn, new ConsultWsServerFrame.ErrorFrame("消息格式无效", requestId));
                return null;
            }
            obj.put("sessionId", sid);
        }
        if ("CHAT".equals(upperType)) {
            normalizeChatMsgType(obj);
        }
        try {
            return objectMapper.treeToValue(obj, ConsultWsClientFrame.class);
        } catch (Exception e) {
            writeControl(conn, new ConsultWsServerFrame.ErrorFrame("消息格式无效", requestId));
            return null;
        }
    }

    private static boolean requiresSessionId(String type) {
        return "SUBSCRIBE".equals(type) || "CHAT".equals(type) || "READ".equals(type);
    }

    private static void normalizeChatMsgType(ObjectNode obj) {
        JsonNode mt = obj.get("msgType");
        String rawMt = textOf(mt);
        if (mt == null || mt.isNull() || (rawMt != null && rawMt.isBlank())) {
            obj.put("msgType", ConsultMsgType.TEXT.code());
        } else if (rawMt != null) {
            obj.put("msgType", rawMt.trim().toUpperCase(Locale.ROOT));
        }
    }

    private void dispatch(Conn conn, ConsultWsClientFrame frame) {
        switch (frame) {
            case ConsultWsClientFrame.SubscribeFrame(Long sessionId) -> subscribe(conn, sessionId);
            case ConsultWsClientFrame.ChatFrame(Long sessionId, @Nullable ConsultMsgType msgType,
                                                @Nullable String content, @Nullable String reqId) -> {
                try {
                    chat(conn, sessionId, msgType, content, reqId);
                } catch (BizException e) {
                    chatFailed(conn, e.getMessage(), reqId);
                } catch (RuntimeException e) {
                    // 原因: 非预期异常同样须按 requestId 回执，防止前端一直等到发送超时
                    log.error("问诊消息保存失败 key={}", conn.getKey(), e);
                    chatFailed(conn, "消息未保存，请稍后重试", reqId);
                }
            }
            case ConsultWsClientFrame.ReadFrame(Long sessionId) -> read(conn, sessionId);
            case ConsultWsClientFrame.PingFrame() -> writeControl(conn, new ConsultWsServerFrame.PongFrame());
        }
    }

    /**
     * 原子条件注销当前连接（已被顶号替换则直接返回，不触碰新连接与在线态）；
     * 医生连接注销后向其原订阅房间广播 {@code PRESENCE(doctorOnline=false)}，
     * 并仅当该医生已无其余活动连接（{@code !registry.doctorConnected}）时才将库内在线状态置为离线。
     */
    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        Conn conn = conn(session);
        if (conn == null) {
            return;
        }
        // 原因: 顶号时旧连接晚到关闭回调，条件删除避免误删刚登记的新连接或误改医生在线态
        if (registry.close(conn.getKey(), conn) == null) {
            return;
        }
        LoginUser user = conn.getUser();
        if (!user.isDoctor()) {
            return;
        }
        for (Long roomId : conn.getRooms()) {
            broadcast(roomId, new ConsultWsServerFrame.PresenceFrame(roomId, false), conn.getKey());
        }
        Long doctorId = user.getDoctorId();
        if (doctorId != null && !registry.doctorConnected(doctorId)) {
            consultService.markDoctorOnline(doctorId, false);
        }
    }

    private void subscribe(Conn conn, Long sessionId) {
        join(conn, sessionId);
        List<ConsultMessageVo> recent = consultService.recent(sessionId, RECENT_HISTORY_LIMIT);
        write(conn, sessionId, new ConsultWsServerFrame.HistoryFrame(sessionId, recent));
        boolean doctorOnline = registry.inRoom(sessionId).stream().anyMatch(c -> c.getUser().isDoctor());
        write(conn, sessionId, new ConsultWsServerFrame.PresenceFrame(sessionId, doctorOnline));
    }

    private void chat(Conn conn, Long sessionId, @Nullable ConsultMsgType msgType,
                      @Nullable String content, @Nullable String requestId) {
        // 原因: 本类 `join` 先经 `requireMember` 验权再入房，`send` 持会话锁再核验状态，不信任客户端房间状态
        join(conn, sessionId);
        // 原因: 未读计数不看对方是否在线，避免推送丢帧后红点永久漏记
        ConsultMessageVo msg = consultService.send(sessionId, msgType, content);
        broadcast(sessionId, new ConsultWsServerFrame.MsgFrame(msg), null);
        if (requestId != null) {
            write(conn, sessionId, new ConsultWsServerFrame.AckFrame(sessionId, requestId, msg));
        }
    }

    private void read(Conn conn, Long sessionId) {
        join(conn, sessionId);
        List<Long> ids = consultService.markRead(sessionId);
        broadcastRead(conn, sessionId, ids);
    }

    private void broadcastRead(Conn conn, Long sessionId, List<Long> ids) {
        ConsultSenderRole role = conn.getUser().isDoctor()
                ? ConsultSenderRole.DOCTOR
                : ConsultSenderRole.USER;
        if (ids.isEmpty()) {
            broadcast(sessionId, new ConsultWsServerFrame.ReadReceiptFrame(sessionId, role, List.of()), conn.getKey());
            return;
        }
        for (int from = 0; from < ids.size(); from += 200) {
            List<Long> batch = ids.subList(from, Math.min(from + 200, ids.size()));
            broadcast(sessionId, new ConsultWsServerFrame.ReadReceiptFrame(sessionId, role, batch), conn.getKey());
        }
    }

    private void join(Conn conn, Long sessionId) {
        consultService.requireMember(sessionId);
        if (conn.getRooms().contains(sessionId)) {
            return;
        }
        registry.join(conn, sessionId);
        if (conn.getUser().isDoctor()) {
            broadcast(sessionId, new ConsultWsServerFrame.PresenceFrame(sessionId, true), conn.getKey());
        }
    }

    private void broadcast(Long roomId, ConsultWsServerFrame payload, @Nullable String exceptKey) {
        List<Conn> targets = registry.inRoom(roomId);
        for (Conn c : targets) {
            if (exceptKey == null || !exceptKey.equals(c.getKey())) {
                write(c, roomId, payload);
            }
        }
    }

    private void write(Conn conn, Long sessionId, ConsultWsServerFrame payload) {
        consultPush.send(conn, sessionId, payload);
    }

    private void writeControl(Conn conn, ConsultWsServerFrame payload) {
        consultPush.sendControl(conn, payload);
    }

    private void err(Conn conn, @Nullable String msg) {
        String text = msg == null || msg.isBlank() ? "服务处理失败，请稍后重试" : msg;
        writeControl(conn, new ConsultWsServerFrame.ErrorFrame(text, null));
    }

    private void chatFailed(Conn conn, @Nullable String msg, @Nullable String requestId) {
        String text = msg == null || msg.isBlank() ? "消息未保存，请稍后重试" : msg;
        writeControl(conn, new ConsultWsServerFrame.ErrorFrame(text, requestId == null ? "" : requestId));
    }

    private void closeQuietly(Conn conn) {
        WebSocketSession ws = conn.getWs();
        if (ws == null) {
            return;
        }
        try {
            ws.close(CloseStatus.NORMAL.withReason("replaced"));
        } catch (IOException e) {
            log.debug("关闭被顶掉的连接失败 key={}", conn.getKey());
        }
    }

    private void runAs(LoginUser user, Runnable body) {
        UserContext.set(user);
        try {
            body.run();
        } catch (BizException e) {
            err(connOf(user), e.getMessage());
        } catch (Exception e) {
            log.error("WebSocket 处理异常 key={}", user == null ? "?" : user.getId(), e);
            err(connOf(user), "服务处理失败，请稍后重试");
        } finally {
            UserContext.clear();
        }
    }

    private Conn connOf(LoginUser user) {
        Conn cur = registry.find(ConsultSocketRegistry.keyOf(user));
        return cur == null ? new Conn(ConsultSocketRegistry.keyOf(user), user, null) : cur;
    }

    private static LoginUser user(WebSocketSession session) {
        return Objects.requireNonNull((LoginUser) session.getAttributes().get(WsHandshakeInterceptor.ATTR_USER));
    }

    private static @Nullable Conn conn(WebSocketSession session) {
        Object v = session.getAttributes().get(ATTR_CONN);
        return v instanceof Conn c ? c : null;
    }

    private static @Nullable String textOf(@Nullable JsonNode node) {
        return node != null && node.isString() ? node.asString() : null;
    }

    private static @Nullable Long asLong(@Nullable JsonNode node) {
        if (node == null || node.isNull()) {
            return null;
        }
        if (node.isIntegralNumber()) {
            return node.asLong();
        }
        if (node.isString()) {
            String s = node.asString().trim();
            if (!s.isEmpty() && s.chars().allMatch(Character::isDigit)) {
                try {
                    return Long.valueOf(s);
                } catch (NumberFormatException ignored) {
                    return null;
                }
            }
        }
        return null;
    }
}
