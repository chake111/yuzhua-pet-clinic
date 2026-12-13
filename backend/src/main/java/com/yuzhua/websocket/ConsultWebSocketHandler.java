package com.yuzhua.websocket;

import com.yuzhua.common.BizException;
import com.yuzhua.common.TraceIdFilter;
import com.yuzhua.consult.ws.ConsultWsClientFrame;
import com.yuzhua.consult.ws.ConsultWsServerFrame;
import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.ConsultSenderRole;
import com.yuzhua.security.AccountGuard;
import com.yuzhua.coordination.RedisPresence.Action;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.JwtUtils;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.security.WsHandshakeInterceptor;
import com.yuzhua.service.ConsultService;
import com.yuzhua.vo.ConsultMessageVo;
import com.yuzhua.websocket.ConsultSocketRegistry.Conn;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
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
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 图文问诊的 WebSocket 端点。
 *
 * 协议统一使用 {@code {type: ...}} JSON 密封帧信封（五类上行 / 十一类下行）：
 *   上行（本端点处理）：AUTH / SUBSCRIBE / CHAT / READ / PING；
 *   本端点下发下行：READY / HISTORY / MSG / ACK / READ / PRESENCE / ERROR / PONG；
 *   经 {@link ConsultPush} 下发下行：SESSION / MESSAGE_VISIBILITY / MODERATION。
 * 建连后须在超时窗口内通过首帧 {@code AUTH} 完成鉴权，鉴权通过前不登记连接表亦不标医生在线。
 * 消息先落库再推送，且 SUBSCRIBE 只补历史不标已读，已读仅由显式 READ 帧触发。
 */
@Slf4j
@Component
public class ConsultWebSocketHandler extends TextWebSocketHandler implements DisposableBean {

    public static final String ATTR_CONN = "wsConn";

    private static final int WS_SEND_TIME_LIMIT_MS = 5000;
    private static final int WS_BUFFER_SIZE_BYTES = 256 * 1024;
    private static final int RECENT_HISTORY_LIMIT = 20;
    private static final int READ_RECEIPT_BATCH_SIZE = 200;
    private static final int MAX_UNAUTHENTICATED_SESSIONS = 256;
    private static final long DEFAULT_AUTH_TIMEOUT_MS = 10_000L;

    private final ConsultService consultService;
    private final ConsultSocketRegistry registry;
    private final ConsultPush consultPush;
    private final ObjectMapper objectMapper;
    private final AccountGuard accountGuard;
    private final JwtUtils jwtUtils;
    private final long authTimeoutMs;
    @Autowired
    private @Nullable ConsultRelay relay;
    private final ConcurrentHashMap<String, PendingAuth> pendingAuths = new ConcurrentHashMap<>();
    private final AtomicInteger pendingCount = new AtomicInteger();
    private final ScheduledExecutorService authTimeoutExecutor;

    @Autowired
    public ConsultWebSocketHandler(ConsultService consultService,
                                   ConsultSocketRegistry registry,
                                   ConsultPush consultPush,
                                   ObjectMapper objectMapper,
                                   AccountGuard accountGuard,
                                   JwtUtils jwtUtils) {
        this(consultService, registry, consultPush, objectMapper, accountGuard, jwtUtils, DEFAULT_AUTH_TIMEOUT_MS);
    }

    ConsultWebSocketHandler(ConsultService consultService,
                            ConsultSocketRegistry registry,
                            ConsultPush consultPush,
                            ObjectMapper objectMapper,
                            AccountGuard accountGuard,
                            JwtUtils jwtUtils,
                            long authTimeoutMs) {
        this.consultService = consultService;
        this.registry = registry;
        this.consultPush = consultPush;
        this.objectMapper = objectMapper;
        this.accountGuard = accountGuard;
        this.jwtUtils = jwtUtils;
        this.authTimeoutMs = authTimeoutMs;
        this.authTimeoutExecutor = Executors.newSingleThreadScheduledExecutor(
                Thread.ofPlatform().daemon().name("ws-auth-timeout").factory());
    }

    private enum AuthState {
        PENDING,
        AUTHENTICATING,
        AUTHENTICATED,
        CLOSED
    }

    private static final class PendingAuth {
        private AuthState state = AuthState.PENDING;
        private @Nullable ScheduledFuture<?> timeoutTask;
    }

    /**
     * 建连初始化：以全局 256 未鉴权连接上限和默认 10s 超时窗口登记待鉴权门控，
     * 超限立即以 {@code POLICY_VIOLATION} 关闭；鉴权通过前不注册在线连接表亦不标医生上线。
     */
    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        TraceIdFilter.runWithTraceId(() -> registerPendingAuth(session));
    }

    private void registerPendingAuth(WebSocketSession session) {
        if (pendingCount.incrementAndGet() > MAX_UNAUTHENTICATED_SESSIONS) {
            pendingCount.decrementAndGet();
            closeWithStatus(session, CloseStatus.POLICY_VIOLATION.withReason("too many pending sessions"));
            return;
        }
        pendingAuths.compute(session.getId(), (id, existing) -> {
            PendingAuth pending = new PendingAuth();
            synchronized (pending) {
                pending.timeoutTask = authTimeoutExecutor.schedule(
                        () -> onAuthTimeout(session, pending), authTimeoutMs, TimeUnit.MILLISECONDS);
            }
            return pending;
        });
    }

    /**
     * 每次入站处理使用独立追踪号，使验活、解析与业务日志可以关联。回调退出时还原线程的追踪上下文。
     */
    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) {
        TraceIdFilter.runWithTraceId(() -> processMessage(session, message.getPayload()));
    }

    private void processMessage(WebSocketSession session, String payload) {
        Conn conn = conn(session);
        if (conn == null) {
            handleUnauthenticatedMessage(session, payload);
            return;
        }
        if (registry.find(conn.getKey()) != conn || relay != null && !relay.lease(conn, Action.TOUCH)) {
            closeQuietly(conn);
            return;
        }
        if (!active(conn.getUser())) {
            WebSocketSession ws = conn.getWs();
            if (ws != null) {
                closeWithStatus(ws, CloseStatus.POLICY_VIOLATION.withReason("account disabled"));
            }
            return;
        }
        ConsultWsClientFrame frame = parseInboundFrame(conn, payload);
        if (frame == null) {
            return;
        }
        runAs(conn, () -> dispatch(conn, frame));
    }

    /**
     * 停机时持待鉴权对象的锁写入 CLOSED，让随后取得同一把锁的超时任务直接退出。
     * 清空待鉴权映射后重置对应计数，再关闭调度线程池。已鉴权连接由 WebSocket 的关闭回调清理。
     */
    @Override
    public void destroy() {
        for (PendingAuth pending : pendingAuths.values()) {
            synchronized (pending) {
                pending.state = AuthState.CLOSED;
                cancelTimeout(pending);
            }
        }
        pendingAuths.clear();
        pendingCount.set(0);
        authTimeoutExecutor.shutdownNow();
    }

    private void onAuthTimeout(WebSocketSession session, PendingAuth pending) {
        boolean timedOut = false;
        synchronized (pending) {
            if (pending.state == AuthState.PENDING) {
                pending.state = AuthState.CLOSED;
                timedOut = true;
            }
        }
        if (timedOut) {
            cleanupPendingAuth(session, pending);
            closeWithStatus(session, CloseStatus.POLICY_VIOLATION.withReason("auth timeout"));
        }
    }

    private void handleUnauthenticatedMessage(WebSocketSession session, String payload) {
        PendingAuth pending = pendingAuths.get(session.getId());
        if (pending == null) {
            closeWithStatus(session, CloseStatus.POLICY_VIOLATION.withReason("unauthenticated"));
            return;
        }
        synchronized (pending) {
            if (pending.state != AuthState.PENDING) {
                return;
            }
            pending.state = AuthState.AUTHENTICATING;
            cancelTimeout(pending);
        }
        ConsultWsClientFrame.AuthFrame authFrame = parseAuthFrame(payload);
        if (authFrame == null) {
            failPendingAuth(session, pending, "unauthenticated");
            return;
        }
        LoginUser user = verifyAuthUser(session, pending, authFrame.token());
        if (user == null) {
            return;
        }
        boolean activated = false;
        synchronized (pending) {
            // 原因: accountGuard.active 可能阻塞，返回后必须在锁内复核未断连关闭再登记在线状态
            if (pending.state == AuthState.AUTHENTICATING && session.isOpen()) {
                pending.state = AuthState.AUTHENTICATED;
                activated = true;
            }
        }
        cleanupPendingAuth(session, pending);
        if (activated) {
            activateSession(session, user, authFrame.sessionId());
        }
    }

    private @Nullable LoginUser verifyAuthUser(WebSocketSession session, PendingAuth pending, String token) {
        LoginUser user = token.isBlank() ? null : jwtUtils.parse(jwtUtils.strip(token));
        if (user == null) {
            failPendingAuth(session, pending, "unauthorized");
            return null;
        }
        Object expected = session.getAttributes().get(WsHandshakeInterceptor.ATTR_WORKSPACE);
        if (expected instanceof Long workspace && workspace.longValue() != user.getWorkspaceId()) {
            failPendingAuth(session, pending, "forbidden");
            return null;
        }
        if (!user.isClient() && !user.isDoctor()) {
            failPendingAuth(session, pending, "forbidden");
            return null;
        }
        if (!active(user)) {
            failPendingAuth(session, pending, "unauthorized");
            return null;
        }
        return user;
    }

    private boolean active(LoginUser user) {
        ClinicContext.set(user.getWorkspaceId(), user.getClinicId());
        try {
            return accountGuard.active(user);
        } finally {
            ClinicContext.clear();
        }
    }

    private void activateSession(WebSocketSession session, LoginUser user, @Nullable Long sessionId) {
        session.getAttributes().put(WsHandshakeInterceptor.ATTR_USER, user);
        // 原因: 同账号可能同时收到广播与回执写帧，用串行化包装避免 WebSocket 并发写异常
        Conn conn = new Conn(ConsultSocketRegistry.keyOf(user), user,
                new ConcurrentWebSocketSessionDecorator(session, WS_SEND_TIME_LIMIT_MS, WS_BUFFER_SIZE_BYTES));
        session.getAttributes().put(ATTR_CONN, conn);

        Conn stale = registry.open(conn);
        if (stale != null) {
            closeQuietly(stale);
        }
        runAs(conn, () -> {
            if (relay != null) {
                relay.lease(conn, Action.OPEN);
            }
            Long doctorId = user.getDoctorId();
            if (user.isDoctor() && doctorId != null) {
                consultService.markDoctorOnline(doctorId, true);
            }
            writeControl(conn, new ConsultWsServerFrame.ReadyFrame(String.valueOf(user.getName())));
            if (sessionId != null) {
                subscribe(conn, sessionId);
            }
        });
    }

    private ConsultWsClientFrame.@Nullable AuthFrame parseAuthFrame(String payload) {
        JsonNode root;
        try {
            root = objectMapper.readTree(payload);
        } catch (Exception e) {
            return null;
        }
        if (!(root instanceof ObjectNode rawObj)) {
            return null;
        }
        String rawType = textOf(rawObj.get("type"));
        if (rawType == null || !"AUTH".equals(rawType.trim().toUpperCase(Locale.ROOT))) {
            return null;
        }
        String rawToken = textOf(rawObj.get("token"));
        return new ConsultWsClientFrame.AuthFrame(rawToken == null ? "" : rawToken, asLong(rawObj.get("sessionId")));
    }

    private void failPendingAuth(WebSocketSession session, PendingAuth pending, String reason) {
        synchronized (pending) {
            pending.state = AuthState.CLOSED;
        }
        cleanupPendingAuth(session, pending);
        closeWithStatus(session, CloseStatus.POLICY_VIOLATION.withReason(reason));
    }

    private void cleanupPendingAuth(WebSocketSession session, PendingAuth pending) {
        if (pendingAuths.remove(session.getId(), pending)) {
            pendingCount.decrementAndGet();
        }
    }

    private static void cancelTimeout(PendingAuth pending) {
        if (pending.timeoutTask != null) {
            pending.timeoutTask.cancel(false);
            pending.timeoutTask = null;
        }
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
            case ConsultWsClientFrame.AuthFrame _ ->
                    err(conn, "连接已完成鉴权，无需重复发送 AUTH");
            case ConsultWsClientFrame.SubscribeFrame(Long sessionId) -> subscribe(conn, sessionId);
            case ConsultWsClientFrame.ChatFrame request -> {
                String reqId = request.requestId();
                try {
                    chat(conn, request);
                } catch (BizException e) {
                    chatFailed(conn, e.getMessage(), reqId);
                } catch (RuntimeException e) {
                    // 原因: 非预期异常同样须按 requestId 回执，防止前端一直等到发送超时
                    log.error("问诊消息保存失败 key={}", conn.getKey(), e);
                    chatFailed(conn, "消息未保存，请稍后重试", reqId);
                }
            }
            case ConsultWsClientFrame.ReadFrame(Long sessionId) -> read(conn, sessionId);
            case ConsultWsClientFrame.PingFrame() -> consultPush.sendVerified(conn, new ConsultWsServerFrame.PongFrame());
        }
    }

    /**
     * 原子条件注销当前连接（未鉴权连接仅清理待鉴权计数并直接返回，已被顶号替换则不触碰新连接）；
     * 医生连接注销后向其原订阅房间广播 {@code PRESENCE(doctorOnline=false)}，
     * 并仅当该医生已无其余活动连接（{@code !registry.doctorConnected}）时才将库内在线状态置为离线。
     */
    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        TraceIdFilter.runWithTraceId(() -> unregister(session));
    }

    private void unregister(WebSocketSession session) {
        PendingAuth pending = pendingAuths.get(session.getId());
        if (pending != null) {
            boolean wasPending;
            synchronized (pending) {
                wasPending = pending.state == AuthState.PENDING || pending.state == AuthState.AUTHENTICATING;
                if (wasPending) {
                    pending.state = AuthState.CLOSED;
                    cancelTimeout(pending);
                }
            }
            if (wasPending) {
                cleanupPendingAuth(session, pending);
                return;
            }
        }
        Conn conn = conn(session);
        if (conn == null) {
            return;
        }
        // 原因: 顶号时旧连接晚到关闭回调，条件删除避免误删刚登记的新连接或误改医生在线态
        if (registry.close(conn.getKey(), conn) == null) {
            return;
        }
        runAs(conn, () -> offline(conn));
    }

    private void offline(Conn conn) {
        LoginUser user = conn.getUser();
        if (relay != null && !relay.lease(conn, Action.CLOSE)) {
            return;
        }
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
        var member = consultService.requireMember(sessionId);
        ensureJoined(conn, sessionId);
        List<ConsultMessageVo> recent = consultService.recent(sessionId, RECENT_HISTORY_LIMIT);
        write(conn, sessionId, new ConsultWsServerFrame.HistoryFrame(sessionId, recent));
        boolean doctorOnline = registry.inRoom(sessionId).stream().anyMatch(c -> c.getUser().isDoctor());
        if (relay != null && member != null) {
            doctorOnline = relay.doctorConnected(member.getDoctorId(), doctorOnline);
        }
        write(conn, sessionId, new ConsultWsServerFrame.PresenceFrame(sessionId, doctorOnline));
    }

    private void chat(Conn conn, ConsultWsClientFrame.ChatFrame request) {
        Long sessionId = request.sessionId();
        String requestId = request.requestId();
        ConsultMessageVo msg = request.clientMessageId() == null && request.serviceItemId() == null
                ? consultService.send(sessionId, request.msgType(), request.content())
                : consultService.send(sessionId, request.msgType(), request.content(),
                    request.clientMessageId(), request.serviceItemId());
        ensureJoined(conn, sessionId);
        var frame = new ConsultWsServerFrame.MsgFrame(msg);
        consultPush.sendVerified(conn, frame);
        broadcast(sessionId, frame, conn.getKey());
        if (requestId != null) {
            consultPush.sendVerified(conn, new ConsultWsServerFrame.AckFrame(sessionId, requestId, msg));
        }
    }

    private void read(Conn conn, Long sessionId) {
        consultService.markRead(sessionId, ids -> {
            ensureJoined(conn, sessionId);
            broadcastRead(conn, sessionId, ids);
        });
    }

    private void broadcastRead(Conn conn, Long sessionId, List<Long> ids) {
        ConsultSenderRole role = conn.getUser().isDoctor()
                ? ConsultSenderRole.DOCTOR
                : ConsultSenderRole.USER;
        if (ids.isEmpty()) {
            broadcast(sessionId, new ConsultWsServerFrame.ReadReceiptFrame(sessionId, role, List.of()), conn.getKey());
            return;
        }
        for (int from = 0; from < ids.size(); from += READ_RECEIPT_BATCH_SIZE) {
            List<Long> batch = ids.subList(from, Math.min(from + READ_RECEIPT_BATCH_SIZE, ids.size()));
            broadcast(sessionId, new ConsultWsServerFrame.ReadReceiptFrame(sessionId, role, batch), conn.getKey());
        }
    }

    private void ensureJoined(Conn conn, Long sessionId) {
        if (conn.getRooms().contains(sessionId)) {
            return;
        }
        registry.join(conn, sessionId);
        if (conn.getUser().isDoctor()) {
            broadcast(sessionId, new ConsultWsServerFrame.PresenceFrame(sessionId, true), conn.getKey());
        }
    }

    private void broadcast(Long roomId, ConsultWsServerFrame payload, @Nullable String exceptKey) {
        consultPush.forward(roomId, payload, exceptKey);
        List<Conn> targets = registry.inRoom(roomId);
        for (Conn c : targets) {
            if (exceptKey == null || !exceptKey.equals(c.getKey())) {
                try {
                    write(c, roomId, payload);
                } catch (DataAccessException e) {
                    log.warn("问诊广播资格校验失败 sessionId={} receiver={}", roomId, c.getKey(), e);
                }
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
        if (ws != null) {
            closeWithStatus(ws, CloseStatus.NORMAL.withReason("replaced"));
        }
    }

    private void closeWithStatus(WebSocketSession session, CloseStatus status) {
        try {
            session.close(status);
        } catch (IOException e) {
            log.debug("关闭 WebSocket 连接失败 id={} reason={}", session.getId(), status.getReason());
        }
    }

    private void runAs(Conn conn, Runnable body) {
        UserContext.set(conn.getUser());
        ClinicContext.set(conn.getUser().getWorkspaceId(), conn.getUser().getClinicId());
        try {
            body.run();
        } catch (BizException e) {
            err(conn, e.getMessage());
        } catch (Exception e) {
            log.error("WebSocket 处理异常 key={}", conn.getKey(), e);
            err(conn, "服务处理失败，请稍后重试");
        } finally {
            UserContext.clear();
            ClinicContext.clear();
        }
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
