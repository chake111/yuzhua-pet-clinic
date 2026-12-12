package com.yuzhua.it;

import com.yuzhua.consult.ws.ConsultWsServerFrame;
import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.ConsultSessionStatus;
import com.yuzhua.security.UserContext;
import com.yuzhua.service.ConsultService;
import com.yuzhua.websocket.ConsultPush;
import com.yuzhua.websocket.ConsultSocketRegistry;
import com.yuzhua.websocket.ConsultSocketRegistry.Conn;
import jakarta.websocket.DeploymentException;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Predicate;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@TestPropertySource(properties = "yuzhua.security.allowed-origins=https://partner.example.com")
class ConsultWebSocketIT extends MySqlITSupport {

    private static final long SESSION_ID = 9001L;

    @LocalServerPort
    private int port;

    @Autowired
    private ConsultSocketRegistry registry;

    @MockitoSpyBean
    private ConsultPush consultPush;

    @Autowired
    private ConsultService consultService;

    private final List<WebSocketSession> openedSessions = new ArrayList<>();

    @AfterEach
    void closeSessions() throws Exception {
        for (WebSocketSession s : openedSessions) {
            if (s.isOpen()) {
                s.close();
            }
        }
        openedSessions.clear();
    }

    @Test
    void enforcesOriginPolicyQueryToken400AndFirstFrameAuthContract() throws Exception {
        StandardWebSocketClient client = new StandardWebSocketClient();
        String ownerToken = loginToken(mockMvc, "ituser");
        String adminToken = loginAdminToken(mockMvc, "itadmin");

        WebSocketHttpHeaders badOriginHeaders = new WebSocketHttpHeaders();
        badOriginHeaders.setOrigin("https://evil.example.com");
        CompletableFuture<WebSocketSession> badOriginFuture = client.execute(
                new RecordingWsHandler(objectMapper, null), badOriginHeaders, wsUri(""));
        Throwable badOriginErr = catchThrowable(() -> badOriginFuture.get(5, TimeUnit.SECONDS));
        assertThat(badOriginErr)
                .isInstanceOf(ExecutionException.class)
                .hasCauseInstanceOf(DeploymentException.class);
        assertThat(badOriginErr.getCause().getMessage()).contains("403");

        WebSocketHttpHeaders queryTokenHeaders = new WebSocketHttpHeaders();
        queryTokenHeaders.setOrigin(sameOrigin());
        CompletableFuture<WebSocketSession> queryTokenFuture = client.execute(
                new RecordingWsHandler(objectMapper, null), queryTokenHeaders, wsUri("?token=" + ownerToken));
        Throwable queryTokenErr = catchThrowable(() -> queryTokenFuture.get(5, TimeUnit.SECONDS));
        assertThat(queryTokenErr)
                .isInstanceOf(ExecutionException.class)
                .hasCauseInstanceOf(DeploymentException.class);
        assertThat(queryTokenErr.getCause().getMessage()).contains("400");

        WebSocketHttpHeaders partnerHeaders = new WebSocketHttpHeaders();
        partnerHeaders.setOrigin("https://partner.example.com");
        RecordingWsHandler adminHandler = new RecordingWsHandler(
                objectMapper, "{\"type\":\"AUTH\",\"token\":\"" + adminToken + "\"}");
        WebSocketSession adminSession = client.execute(adminHandler, partnerHeaders, wsUri(""))
                .get(5, TimeUnit.SECONDS);
        openedSessions.add(adminSession);
        CloseStatus adminClosed = adminHandler.closedFuture.get(5, TimeUnit.SECONDS);
        assertThat(adminClosed.getCode()).isEqualTo(CloseStatus.POLICY_VIOLATION.getCode());
        assertThat(adminClosed.getReason()).isEqualTo("forbidden");

        WebSocketHttpHeaders forwardedHeaders = new WebSocketHttpHeaders();
        forwardedHeaders.setOrigin("https://yuzhua-petclinic.top");
        forwardedHeaders.add("X-Forwarded-Proto", "https");
        forwardedHeaders.add("X-Forwarded-Host", "yuzhua-petclinic.top");
        forwardedHeaders.add("X-Forwarded-Port", "443");
        RecordingWsHandler noAuthHandler = new RecordingWsHandler(objectMapper, null);
        WebSocketSession noAuthSession = client.execute(noAuthHandler, forwardedHeaders, wsUri(""))
                .get(5, TimeUnit.SECONDS);
        openedSessions.add(noAuthSession);
        CloseStatus timeoutClosed = noAuthHandler.closedFuture.get(15, TimeUnit.SECONDS);
        assertThat(timeoutClosed.getCode()).isEqualTo(CloseStatus.POLICY_VIOLATION.getCode());
        assertThat(timeoutClosed.getReason()).isEqualTo("auth timeout");

        WebSocketHttpHeaders composePortHeaders = new WebSocketHttpHeaders();
        composePortHeaders.setOrigin("http://127.0.0.1:8088");
        composePortHeaders.add("X-Forwarded-Proto", "http");
        composePortHeaders.add("X-Forwarded-Host", "127.0.0.1");
        composePortHeaders.add("X-Forwarded-Port", "8088");
        RecordingWsHandler composeHandler = new RecordingWsHandler(
                objectMapper, "{\"type\":\"AUTH\",\"token\":\"" + ownerToken + "\"}");
        WebSocketSession composeSession = client.execute(composeHandler, composePortHeaders, wsUri(""))
                .get(5, TimeUnit.SECONDS);
        openedSessions.add(composeSession);
        assertThat(composeHandler.awaitFrame(f -> "READY".equals(typeOf(f))).get("type").asString()).isEqualTo("READY");

        WebSocketHttpHeaders mismatchPortHeaders = new WebSocketHttpHeaders();
        mismatchPortHeaders.setOrigin("http://127.0.0.1:9999");
        mismatchPortHeaders.add("X-Forwarded-Proto", "http");
        mismatchPortHeaders.add("X-Forwarded-Host", "127.0.0.1");
        mismatchPortHeaders.add("X-Forwarded-Port", "8088");
        CompletableFuture<WebSocketSession> mismatchFuture = client.execute(
                new RecordingWsHandler(objectMapper, null), mismatchPortHeaders, wsUri(""));
        Throwable mismatchErr = catchThrowable(() -> mismatchFuture.get(5, TimeUnit.SECONDS));
        assertThat(mismatchErr)
                .isInstanceOf(ExecutionException.class)
                .hasCauseInstanceOf(DeploymentException.class);
        assertThat(mismatchErr.getCause().getMessage()).contains("403");
    }

    @Test
    void ownerAndDoctorReceiveReadyHistoryAndRealTimeMsgWithAck() throws Exception {
        seedDoctorAndActiveSession();
        String ownerToken = loginToken(mockMvc, "ituser");
        String docToken = loginAdminToken(mockMvc, "itdoc");

        WsPeer owner = connect(ownerToken, SESSION_ID);
        WsPeer doctor = connect(docToken, SESSION_ID);

        assertThat(owner.handler.awaitFrame(f -> "READY".equals(typeOf(f))).get("type").asString()).isEqualTo("READY");
        assertThat(owner.handler.awaitFrame(f -> "HISTORY".equals(typeOf(f))).get("sessionId").asLong()).isEqualTo(SESSION_ID);
        assertThat(doctor.handler.awaitFrame(f -> "READY".equals(typeOf(f))).get("type").asString()).isEqualTo("READY");
        assertThat(doctor.handler.awaitFrame(f -> "HISTORY".equals(typeOf(f))).get("sessionId").asLong()).isEqualTo(SESSION_ID);

        owner.session.sendMessage(new TextMessage("""
                {"type":"CHAT","sessionId":9001,"msgType":"TEXT","content":"猫咪发烧了","requestId":"req-it-1"}
                """));

        JsonNode ack = owner.handler.awaitFrame(f -> "ACK".equals(typeOf(f)));
        assertThat(ack.get("requestId").asString()).isEqualTo("req-it-1");
        assertThat(ack.get("message").get("content").asString()).isEqualTo("猫咪发烧了");

        JsonNode pushedMsg = doctor.handler.awaitFrame(f -> "MSG".equals(typeOf(f)));
        assertThat(pushedMsg.get("message").get("sessionId").asLong()).isEqualTo(SESSION_ID);
        assertThat(pushedMsg.get("message").get("content").asString()).isEqualTo("猫咪发烧了");
    }

    @Test
    void historyCountsOnlyVisibleMessagesBeforeCursorAndKeepsAdminPageNumbers() throws Exception {
        seedDoctorAndActiveSession();
        jdbc.batchUpdate("""
                INSERT INTO consult_message (id, session_id, sender_id, sender_role, content, hidden)
                VALUES (?, ?, ?, 'USER', 'history', ?)
                """, IntStream.rangeClosed(1, 6)
                .mapToObj(id -> new Object[]{id, SESSION_ID, IT_USER_ID, id == 4 ? 1 : 0}).toList());
        String owner = loginToken(mockMvc, "ituser");
        String admin = loginAdminToken(mockMvc, "itadmin");
        mockMvc.perform(get("/client/consult/{id}/messages", SESSION_ID)
                        .header(authHeaderName(), bearer(owner))
                        .param("beforeId", "5").param("pageSize", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(3))
                .andExpect(jsonPath("$.data.records.length()").value(2))
                .andExpect(jsonPath("$.data.records[0].id").value(3))
                .andExpect(jsonPath("$.data.records[1].id").value(2));
        mockMvc.perform(get("/admin/consult/{id}/messages", SESSION_ID)
                        .header(authHeaderName(), bearer(admin))
                        .param("pageNum", "2").param("pageSize", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(6))
                .andExpect(jsonPath("$.data.current").value(2))
                .andExpect(jsonPath("$.data.records[0].id").value(4))
                .andExpect(jsonPath("$.data.records[1].id").value(3));
    }

    @Test
    void oneReadCompletesInitialMessagesAndLeavesAnInterleavedSendUnread() throws Exception {
        seedDoctorAndActiveSession();
        jdbc.batchUpdate("""
                INSERT INTO consult_message (id, session_id, sender_id, sender_role, content)
                VALUES (?, ?, ?, 'USER', 'initial message')
                """, IntStream.rangeClosed(1, 501)
                .mapToObj(id -> new Object[]{id, SESSION_ID, IT_USER_ID}).toList());
        jdbc.update("UPDATE consult_session SET doctor_unread = 501 WHERE id = ?", SESSION_ID);

        var interleaved = new AtomicBoolean();
        doAnswer(invocation -> {
            if (interleaved.compareAndSet(false, true)) {
                assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM consult_message WHERE is_read = 1",
                        Integer.class)).isEqualTo(500);
                Conn owner = invocation.getArgument(0);
                var reader = UserContext.require();
                try {
                    UserContext.set(owner.getUser());
                    consultService.send(SESSION_ID, ConsultMsgType.TEXT, "interleaved message");
                } finally {
                    UserContext.set(reader);
                }
            }
            return invocation.callRealMethod();
        }).when(consultPush).send(any(), eq(SESSION_ID), any(ConsultWsServerFrame.ReadReceiptFrame.class));

        WsPeer owner = connect(loginToken(mockMvc, "ituser"), SESSION_ID);
        WsPeer doctor = connect(loginAdminToken(mockMvc, "itdoc"), SESSION_ID);
        owner.handler.awaitFrame(frame -> "HISTORY".equals(typeOf(frame)));
        JsonNode messages = doctor.handler.awaitFrame(frame -> "HISTORY".equals(typeOf(frame))).path("messages");
        assertThat(messages.size()).isEqualTo(20);
        assertThat(messages.get(0).path("id").asLong()).isEqualTo(482L);
        assertThat(messages.get(19).path("id").asLong()).isEqualTo(501L);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM consult_message WHERE is_read = 1", Integer.class))
                .isZero();
        assertThat(jdbc.queryForObject("SELECT doctor_unread FROM consult_session WHERE id = ?", Integer.class,
                SESSION_ID)).isEqualTo(501);
        doctor.session.sendMessage(new TextMessage("{\"type\":\"READ\",\"sessionId\":" + SESSION_ID + "}"));

        List<Long> readIds = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            JsonNode receipt = owner.handler.awaitFrame(frame -> "READ".equals(typeOf(frame)));
            receipt.path("readMessageIds").forEach(id -> readIds.add(id.asLong()));
        }
        assertThat(readIds).containsExactlyElementsOf(IntStream.rangeClosed(1, 501).mapToObj(id -> (long) id).toList());
        assertThat(jdbc.queryForObject("SELECT is_read FROM consult_message WHERE id = 501", Integer.class))
                .isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT is_read FROM consult_message WHERE content = 'interleaved message'",
                Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT doctor_unread FROM consult_session WHERE id = ?", Integer.class,
                SESSION_ID)).isEqualTo(1);
    }

    @Test
    void deactivatingAccountClosesWebSocketWithPolicyViolation1008() throws Exception {
        seedDoctorAndActiveSession();
        String ownerToken = loginToken(mockMvc, "ituser");
        WsPeer owner = connect(ownerToken, null);
        assertThat(owner.handler.awaitFrame(f -> "READY".equals(typeOf(f))).get("type").asString()).isEqualTo("READY");

        jdbc.update("UPDATE sys_user SET status = 0 WHERE id = ?", IT_USER_ID);
        owner.session.sendMessage(new TextMessage("{\"type\":\"PING\"}"));

        CloseStatus closed = owner.handler.closedFuture.get(5, TimeUnit.SECONDS);
        assertThat(closed.getCode()).isEqualTo(CloseStatus.POLICY_VIOLATION.getCode());
    }

    @Test
    void adminModerationSendsModerationRemovesSubscriptionAndDropsBusinessPush() throws Exception {
        seedDoctorAndActiveSession();
        String ownerToken = loginToken(mockMvc, "ituser");
        String docToken = loginAdminToken(mockMvc, "itdoc");
        String adminToken = loginAdminToken(mockMvc, "itadmin");

        WsPeer owner = connect(ownerToken, SESSION_ID);
        WsPeer doctor = connect(docToken, SESSION_ID);
        assertThat(owner.handler.awaitFrame(f -> "HISTORY".equals(typeOf(f))).get("sessionId").asLong()).isEqualTo(SESSION_ID);
        assertThat(doctor.handler.awaitFrame(f -> "HISTORY".equals(typeOf(f))).get("sessionId").asLong()).isEqualTo(SESSION_ID);
        assertThat(registry.inRoom(SESSION_ID)).hasSize(2);

        mockMvc.perform(patch("/admin/consult/{id}/moderate", SESSION_ID)
                        .header(authHeaderName(), bearer(adminToken))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"moderateStatus":2,"reason":"违规测试"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));

        JsonNode ownerMod = owner.handler.awaitFrame(f -> "MODERATION".equals(typeOf(f)));
        JsonNode docMod = doctor.handler.awaitFrame(f -> "MODERATION".equals(typeOf(f)));
        assertThat(ownerMod.get("sessionId").asLong()).isEqualTo(SESSION_ID);
        assertThat(ownerMod.get("moderateStatus").asInt()).isEqualTo(2);
        assertThat(docMod.get("moderateStatus").asInt()).isEqualTo(2);
        assertThat(registry.inRoom(SESSION_ID)).isEmpty();
        assertThat(owner.session.isOpen()).isTrue();
        assertThat(doctor.session.isOpen()).isTrue();

        owner.handler.frames.clear();
        doctor.handler.frames.clear();
        consultPush.push(SESSION_ID, new ConsultWsServerFrame.SessionFrame(SESSION_ID, ConsultSessionStatus.CLOSED, null, null));
        Conn ownerConn = registry.find("1:CLIENT:" + IT_USER_ID);
        assertThat(ownerConn).isNotNull();
        consultPush.send(ownerConn, SESSION_ID, new ConsultWsServerFrame.SessionFrame(SESSION_ID, ConsultSessionStatus.CLOSED, null, null));

        owner.session.sendMessage(new TextMessage("{\"type\":\"PING\"}"));
        JsonNode pong = owner.handler.awaitFrame(f -> "PONG".equals(typeOf(f)));
        assertThat(pong.get("type").asString()).isEqualTo("PONG");
        assertThat(owner.handler.frames).noneMatch(f -> "SESSION".equals(typeOf(f)) || "MSG".equals(typeOf(f)));
        assertThat(doctor.handler.frames).noneMatch(f -> "SESSION".equals(typeOf(f)) || "MSG".equals(typeOf(f)));
    }

    private void seedDoctorAndActiveSession() {
        jdbc.update("INSERT INTO admin_user (id, username, password, real_name, role, doctor_id, clinic_id, status, token_version) "
                        + "VALUES (?, ?, ?, ?, ?, ?, 1, 1, 1)",
                9002L, "itdoc", SEED_PASSWORD_HASH, "IT医生账号", "DOCTOR", IT_DOCTOR_ID);
        jdbc.update("INSERT INTO consult_session (id, user_id, doctor_id, pet_id, symptom, status, moderate_status) "
                        + "VALUES (?, ?, ?, ?, ?, 1, 0)",
                SESSION_ID, IT_USER_ID, IT_DOCTOR_ID, FIRST_PET_ID, "发烧精神差");
    }

    private WsPeer connect(String token, @Nullable Long sessionId) throws Exception {
        StandardWebSocketClient client = new StandardWebSocketClient();
        String authPayload = sessionId == null
                ? "{\"type\":\"AUTH\",\"token\":\"" + token + "\"}"
                : "{\"type\":\"AUTH\",\"token\":\"" + token + "\",\"sessionId\":" + sessionId + "}";
        RecordingWsHandler handler = new RecordingWsHandler(objectMapper, authPayload);
        WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
        headers.setOrigin(sameOrigin());
        WebSocketSession session = client.execute(handler, headers, wsUri(""))
                .get(5, TimeUnit.SECONDS);
        openedSessions.add(session);
        return new WsPeer(session, handler);
    }

    private String sameOrigin() {
        return "http://127.0.0.1:" + port;
    }

    private URI wsUri(String query) {
        return URI.create("ws://127.0.0.1:" + port + "/api/ws/consult" + query);
    }

    private static String typeOf(JsonNode node) {
        return node.path("type").asString("");
    }

    private record WsPeer(WebSocketSession session, RecordingWsHandler handler) {
    }

    private static final class RecordingWsHandler extends TextWebSocketHandler {

        private final ObjectMapper mapper;
        private final @Nullable String authPayload;
        private final BlockingQueue<JsonNode> frames = new LinkedBlockingQueue<>();
        private final CompletableFuture<CloseStatus> closedFuture = new CompletableFuture<>();

        private RecordingWsHandler(ObjectMapper mapper, @Nullable String authPayload) {
            this.mapper = mapper;
            this.authPayload = authPayload;
        }

        @Override
        public void afterConnectionEstablished(WebSocketSession session) throws Exception {
            if (authPayload != null) {
                session.sendMessage(new TextMessage(authPayload));
            }
        }

        @Override
        protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
            frames.add(mapper.readTree(message.getPayload()));
        }

        @Override
        public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
            closedFuture.complete(status);
        }

        private JsonNode awaitFrame(Predicate<JsonNode> matcher) throws InterruptedException {
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
            while (System.nanoTime() < deadline) {
                long remainMs = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime());
                JsonNode frame = frames.poll(Math.max(remainMs, 1L), TimeUnit.MILLISECONDS);
                if (frame != null && matcher.test(frame)) {
                    return frame;
                }
            }
            throw new AssertionError("超时未收到预期 WS 帧");
        }
    }
}
