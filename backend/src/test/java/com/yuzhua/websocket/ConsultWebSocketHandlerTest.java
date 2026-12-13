package com.yuzhua.websocket;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.yuzhua.common.BizException;
import com.yuzhua.consult.ws.ConsultWsServerFrame;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.ConsultSenderRole;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.props.AppProperties;
import com.yuzhua.security.AccountGuard;
import com.yuzhua.security.JwtUtils;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.service.ConsultService;
import com.yuzhua.vo.ConsultMessageVo;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.LongStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class ConsultWebSocketHandlerTest {

    private static final String TEST_SECRET = "consult-ws-handler-test-secret-0123456789!";
    private static final AtomicInteger SESSION_SEQ = new AtomicInteger();

    private JsonMapper mapper;
    private ConsultService consultService;
    private ConsultSocketRegistry registry;
    private AccountGuard accountGuard;
    private ConsultDeliveryGuard deliveryGuard;
    private JwtUtils jwtUtils;
    private ConsultWebSocketHandler handler;
    private List<String> sentPayloads;
    private WebSocketSession wsSession;
    private LoginUser clientUser;
    private String clientToken;

    @BeforeEach
    void setUp() throws Exception {
        mapper = JsonMapper.builder()
                .changeDefaultPropertyInclusion(v -> v.withValueInclusion(JsonInclude.Include.NON_NULL))
                .build();
        consultService = mock(ConsultService.class);
        registry = new ConsultSocketRegistry();
        accountGuard = mock(AccountGuard.class);
        AppProperties props = new AppProperties();
        props.getJwt().setSecret(TEST_SECRET);
        jwtUtils = new JwtUtils(props);
        deliveryGuard = mock(ConsultDeliveryGuard.class);
        when(deliveryGuard.checkAccount(any())).thenReturn(ConsultDeliveryGuard.Decision.OK);
        when(deliveryGuard.checkBusiness(any(), any())).thenReturn(ConsultDeliveryGuard.Decision.OK);
        ConsultPush push = new ConsultPush(registry, deliveryGuard, mapper);
        handler = new ConsultWebSocketHandler(consultService, registry, push, mapper, accountGuard, jwtUtils);

        clientUser = new LoginUser(7L, "user7", "小七", null, TokenType.CLIENT, UserRole.USER, null, 1, null);
        clientToken = jwtUtils.create(clientUser);
        when(accountGuard.active(argThat(u -> u != null && Long.valueOf(7L).equals(u.getId())))).thenReturn(true);

        sentPayloads = new ArrayList<>();
        wsSession = mockSession(sentPayloads);
        establishAndAuth(handler, wsSession, clientToken, null);
        sentPayloads.clear();
    }

    @AfterEach
    void tearDown() {
        handler.destroy();
        UserContext.clear();
    }

    @Test
    void malformedJsonAndMissingSessionIdPreserveRequestIdInErrorFrame() throws Exception {
        handler.handleTextMessage(wsSession, new TextMessage("{not-json"));
        JsonNode badJson = mapper.readTree(sentPayloads.get(0));
        assertEquals("ERROR", badJson.get("type").asString());
        assertFalse(badJson.has("requestId"));

        sentPayloads.clear();
        handler.handleTextMessage(wsSession, new TextMessage("""
                {"type":"CHAT","requestId":"req-missing-sid","content":"hello"}
                """));
        JsonNode missingSid = mapper.readTree(sentPayloads.get(0));
        assertEquals("ERROR", missingSid.get("type").asString());
        assertEquals("req-missing-sid", missingSid.get("requestId").asString());

        sentPayloads.clear();
        handler.handleTextMessage(wsSession, new TextMessage("""
                {"type":"CHAT","sessionId":12,"msgType":"AUDIO","requestId":"req-bad-type","content":"hello"}
                """));
        JsonNode badMsgType = mapper.readTree(sentPayloads.get(0));
        assertEquals("ERROR", badMsgType.get("type").asString());
        assertEquals("req-bad-type", badMsgType.get("requestId").asString());
    }

    @Test
    void normalizesLowercaseTypeStringSessionIdAndDefaultMsgType() throws Exception {
        ConsultMessageVo saved = new ConsultMessageVo(
                99L, 12L, 7L, ConsultSenderRole.USER, "小七", null,
                ConsultMsgType.TEXT, "你好", 0, 0, null, null, null,
                LocalDateTime.of(2026, 11, 25, 12, 0));
        when(consultService.send(12L, ConsultMsgType.TEXT, "你好")).thenAnswer(inv -> {
            assertThat(UserContext.get()).isNotNull();
            assertThat(UserContext.get().getId()).isEqualTo(7L);
            assertThat(registry.inRoom(12L)).isEmpty();
            return saved;
        });

        handler.handleTextMessage(wsSession, new TextMessage("""
                {"type":"chat","sessionId":"12","content":"你好","requestId":"req-99"}
                """));

        verify(consultService).send(12L, ConsultMsgType.TEXT, "你好");
        assertEquals(2, sentPayloads.size());
        JsonNode msgNode = mapper.readTree(sentPayloads.get(0));
        assertEquals("MSG", msgNode.get("type").asString());
        assertEquals(99L, msgNode.get("message").get("id").asLong());

        JsonNode ackNode = mapper.readTree(sentPayloads.get(1));
        assertEquals("ACK", ackNode.get("type").asString());
        assertEquals(12L, ackNode.get("sessionId").asLong());
        assertEquals("req-99", ackNode.get("requestId").asString());
    }

    @Test
    void lowercasePingAndStringSessionSubscribeWorkAndServerFramesRespectNonNull() throws Exception {
        clearInvocations(accountGuard, deliveryGuard);
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"ping\"}"));
        JsonNode pong = mapper.readTree(sentPayloads.get(0));
        assertEquals("PONG", pong.get("type").asString());
        verify(accountGuard).active(any());
        verifyNoInteractions(deliveryGuard);

        sentPayloads.clear();
        when(consultService.recent(15L, 20)).thenReturn(List.of());
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"subscribe\",\"sessionId\":\"15\"}"));
        assertEquals("HISTORY", mapper.readTree(sentPayloads.get(0)).get("type").asString());
        JsonNode presence = mapper.readTree(sentPayloads.get(1));
        assertEquals("PRESENCE", presence.get("type").asString());
        assertFalse(presence.get("doctorOnline").asBoolean());

        ConsultWsServerFrame hiddenFrame = new ConsultWsServerFrame.MessageVisibilityFrame(15L, 8L, 1, null);
        JsonNode hiddenJson = mapper.readTree(mapper.writeValueAsString(hiddenFrame));
        assertEquals("MESSAGE_VISIBILITY", hiddenJson.get("type").asString());
        assertFalse(hiddenJson.has("message"));

        ConsultWsServerFrame modFrame = new ConsultWsServerFrame.ModerationFrame(15L, ConsultModerationStatus.VIOLATION);
        JsonNode modJson = mapper.readTree(mapper.writeValueAsString(modFrame));
        assertEquals("MODERATION", modJson.get("type").asString());
        assertEquals(2, modJson.get("moderateStatus").asInt());
        assertTrue(modJson.has("sessionId"));
    }

    @Test
    void disabledAccountChatFailuresReadReceiptAndDoctorDisconnect() throws Exception {
        when(consultService.send(16L, ConsultMsgType.TEXT, "fail"))
                .thenThrow(new BizException("会话已关闭"))
                .thenThrow(new RuntimeException("db"));
        handler.handleTextMessage(wsSession, new TextMessage("""
                {"type":"CHAT","sessionId":16,"content":"fail","requestId":"req-biz"}
                """));
        JsonNode bizErr = mapper.readTree(sentPayloads.get(0));
        assertEquals("ERROR", bizErr.get("type").asString());
        assertEquals("req-biz", bizErr.get("requestId").asString());

        sentPayloads.clear();
        handler.handleTextMessage(wsSession, new TextMessage("""
                {"type":"CHAT","sessionId":16,"content":"fail","requestId":"req-rt"}
                """));
        JsonNode rtErr = mapper.readTree(sentPayloads.get(0));
        assertEquals("req-rt", rtErr.get("requestId").asString());

        LoginUser docUser = new LoginUser(88L, "doc1", "王医生", null, TokenType.ADMIN, UserRole.DOCTOR, 1L, 1, null);
        when(accountGuard.active(argThat(u -> u != null && Long.valueOf(88L).equals(u.getId())))).thenReturn(true);
        List<String> docPayloads = new ArrayList<>();
        WebSocketSession docWs = mockSession(docPayloads);

        when(consultService.recent(16L, 20)).thenReturn(List.of());
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"SUBSCRIBE\",\"sessionId\":16}"));
        sentPayloads.clear();

        establishAndAuth(handler, docWs, jwtUtils.create(docUser), null);
        verify(consultService).markDoctorOnline(1L, true);
        handler.handleTextMessage(docWs, new TextMessage("{\"type\":\"SUBSCRIBE\",\"sessionId\":16}"));
        assertThat(sentPayloads).anySatisfy(p -> {
            JsonNode n = mapper.readTree(p);
            assertEquals("PRESENCE", n.get("type").asString());
            assertTrue(n.get("doctorOnline").asBoolean());
        });

        docPayloads.clear();
        sentPayloads.clear();
        replyWithReadIds(16L, List.of(101L));
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"READ\",\"sessionId\":16}"));
        assertEquals("READ", mapper.readTree(docPayloads.get(0)).get("type").asString());

        handler.afterConnectionClosed(docWs, CloseStatus.NORMAL);
        verify(consultService).markDoctorOnline(1L, false);
        assertThat(sentPayloads).anySatisfy(p -> {
            JsonNode n = mapper.readTree(p);
            assertEquals("PRESENCE", n.get("type").asString());
            assertFalse(n.get("doctorOnline").asBoolean());
        });

        when(accountGuard.active(any())).thenReturn(false);
        sentPayloads.clear();
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"PING\"}"));
        assertThat(sentPayloads).isEmpty();
        verify(wsSession).close(CloseStatus.POLICY_VIOLATION.withReason("account disabled"));
    }

    @Test
    void connectionReplacementAutoSubscribeAndStaleCloseIsolation() throws Exception {
        LoginUser docUser = new LoginUser(77L, "doc77", "李医生", null, TokenType.ADMIN, UserRole.DOCTOR, 5L, 1, null);
        String docToken = jwtUtils.create(docUser);
        when(accountGuard.active(argThat(u -> u != null && Long.valueOf(77L).equals(u.getId())))).thenReturn(true);
        when(consultService.recent(21L, 20)).thenReturn(List.of());

        List<String> firstPayloads = new ArrayList<>();
        WebSocketSession firstWs = mockSession(firstPayloads);
        establishAndAuth(handler, firstWs, docToken, 21L);

        assertThat(firstPayloads).hasSize(3);
        assertThat(mapper.readTree(firstPayloads.get(0)).get("type").asString()).isEqualTo("READY");
        assertThat(mapper.readTree(firstPayloads.get(0)).get("name").asString()).isEqualTo("李医生");
        assertThat(mapper.readTree(firstPayloads.get(1)).get("type").asString()).isEqualTo("HISTORY");
        assertThat(mapper.readTree(firstPayloads.get(2)).get("type").asString()).isEqualTo("PRESENCE");
        assertThat(mapper.readTree(firstPayloads.get(2)).get("doctorOnline").asBoolean()).isTrue();
        assertThat(UserContext.get()).isNull();

        List<String> secondPayloads = new ArrayList<>();
        WebSocketSession secondWs = mockSession(secondPayloads);
        doThrow(new IOException("close fail")).when(firstWs).close(any());

        establishAndAuth(handler, secondWs, docToken, null);
        verify(firstWs).close(CloseStatus.NORMAL.withReason("replaced"));

        handler.afterConnectionClosed(firstWs, CloseStatus.NORMAL);
        verify(consultService, never()).markDoctorOnline(5L, false);
        assertThat(registry.find(ConsultSocketRegistry.keyOf(docUser))).isNotNull();

        WebSocketSession unknownWs = mockSession(new ArrayList<>());
        handler.afterConnectionClosed(unknownWs, CloseStatus.NORMAL);
    }

    @Test
    void inboundValidationAndBatchedReadReceipts() throws Exception {
        WebSocketSession unknownWs = mockSession(new ArrayList<>());
        handler.handleTextMessage(unknownWs, new TextMessage("{\"type\":\"PING\"}"));
        verify(unknownWs).close(CloseStatus.POLICY_VIOLATION.withReason("unauthenticated"));

        handler.handleTextMessage(wsSession, new TextMessage("[1,2,3]"));
        assertThat(mapper.readTree(sentPayloads.get(0)).get("type").asString()).isEqualTo("ERROR");

        sentPayloads.clear();
        handler.handleTextMessage(wsSession, new TextMessage("{\"sessionId\":1}"));
        handler.handleTextMessage(wsSession, new TextMessage(
                "{\"type\":\"READ\",\"sessionId\":\"abc\",\"requestId\":\"r1\"}"));
        handler.handleTextMessage(wsSession, new TextMessage(
                "{\"type\":\"SUBSCRIBE\",\"sessionId\":\"99999999999999999999999\",\"requestId\":\"r2\"}"));
        handler.handleTextMessage(wsSession, new TextMessage(
                "{\"type\":\"SUBSCRIBE\",\"requestId\":\"r3\"}"));
        assertThat(sentPayloads).hasSize(4);
        assertThat(mapper.readTree(sentPayloads.get(0)).get("type").asString()).isEqualTo("ERROR");
        assertThat(mapper.readTree(sentPayloads.get(1)).get("requestId").asString()).isEqualTo("r1");
        assertThat(mapper.readTree(sentPayloads.get(2)).get("requestId").asString()).isEqualTo("r2");
        assertThat(mapper.readTree(sentPayloads.get(3)).get("requestId").asString()).isEqualTo("r3");

        LoginUser docUser = new LoginUser(88L, "doc1", "王医生", null, TokenType.ADMIN, UserRole.DOCTOR, 1L, 1, null);
        when(accountGuard.active(argThat(u -> u != null && Long.valueOf(88L).equals(u.getId())))).thenReturn(true);
        List<String> docPayloads = new ArrayList<>();
        WebSocketSession docWs = mockSession(docPayloads);
        when(consultService.recent(30L, 20)).thenReturn(List.of());
        establishAndAuth(handler, docWs, jwtUtils.create(docUser), 30L);

        docPayloads.clear();
        replyWithReadIds(30L, List.of());
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"READ\",\"sessionId\":30}"));
        verify(consultService).requireMember(30L);
        assertThat(docPayloads).hasSize(1);
        assertThat(mapper.readTree(docPayloads.get(0)).get("readMessageIds")).isEmpty();

        docPayloads.clear();
        List<Long> bulkIds = LongStream.rangeClosed(1L, 205L).boxed().toList();
        replyWithReadIds(30L, bulkIds);
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"READ\",\"sessionId\":30}"));
        assertThat(docPayloads).hasSize(2);
        assertThat(mapper.readTree(docPayloads.get(0)).get("readMessageIds")).hasSize(200);
        assertThat(mapper.readTree(docPayloads.get(1)).get("readMessageIds")).hasSize(5);
    }

    private void replyWithReadIds(long sessionId, List<Long> ids) {
        doAnswer(invocation -> {
            java.util.function.Consumer<List<Long>> afterBatch = invocation.getArgument(1);
            afterBatch.accept(ids);
            return null;
        }).when(consultService).markRead(eq(sessionId), any());
    }

    @Test
    void readContinuesAfterPresenceAndReceiptDeliveryChecksFail() throws Exception {
        when(consultService.recent(30L, 20)).thenReturn(List.of());
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"SUBSCRIBE\",\"sessionId\":30}"));
        sentPayloads.clear();

        LoginUser doctor = new LoginUser(88L, "doc1", "王医生", null, TokenType.ADMIN, UserRole.DOCTOR, 1L, 1, null);
        when(accountGuard.active(argThat(u -> u != null && Long.valueOf(88L).equals(u.getId())))).thenReturn(true);
        List<String> doctorPayloads = new ArrayList<>();
        WebSocketSession doctorWs = mockSession(doctorPayloads);
        establishAndAuth(handler, doctorWs, jwtUtils.create(doctor), null);
        doctorPayloads.clear();

        when(deliveryGuard.checkBusiness(any(), eq(30L)))
                .thenThrow(new DataAccessResourceFailureException("presence check unavailable"),
                        new DataAccessResourceFailureException("receipt check unavailable"))
                .thenReturn(ConsultDeliveryGuard.Decision.OK);
        doAnswer(invocation -> {
            java.util.function.Consumer<List<Long>> afterBatch = invocation.getArgument(1);
            assertThat(registry.find(ConsultSocketRegistry.keyOf(doctor)).getRooms()).doesNotContain(30L);
            afterBatch.accept(List.of(101L));
            afterBatch.accept(List.of(102L));
            return null;
        }).when(consultService).markRead(eq(30L), any());

        handler.handleTextMessage(doctorWs, new TextMessage("{\"type\":\"READ\",\"sessionId\":30}"));

        assertThat(doctorPayloads).isEmpty();
        assertThat(sentPayloads).hasSize(1);
        assertThat(mapper.readTree(sentPayloads.getFirst()).path("readMessageIds").get(0).asLong()).isEqualTo(102L);
    }

    @Test
    void runAsExceptionRecoveryClearsUserContext() throws Exception {
        when(consultService.recent(31L, 20)).thenThrow(new BizException("无权访问"))
                .thenThrow(new IllegalStateException("boom"));

        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"SUBSCRIBE\",\"sessionId\":31}"));
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"SUBSCRIBE\",\"sessionId\":31}"));

        assertThat(mapper.readTree(sentPayloads.get(0)).get("msg").asString()).isEqualTo("无权访问");
        assertThat(mapper.readTree(sentPayloads.get(1)).get("msg").asString()).isEqualTo("服务处理失败，请稍后重试");
        assertThat(UserContext.get()).isNull();
    }

    @Test
    void failingOldFrameCannotSendAnErrorToTheReplacementConnection() throws Exception {
        List<String> replacementPayloads = new ArrayList<>();
        WebSocketSession replacement = mockSession(replacementPayloads);
        when(consultService.recent(31L, 20)).thenAnswer(invocation -> {
            establishAndAuth(handler, replacement, clientToken, null);
            throw new BizException("旧连接处理失败");
        });

        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"SUBSCRIBE\",\"sessionId\":31}"));

        assertThat(replacementPayloads).hasSize(1);
        assertEquals("READY", mapper.readTree(replacementPayloads.getFirst()).path("type").asString());
        assertThat(UserContext.get()).isNull();
    }

    @Test
    void chatNormalizedImageWithoutRequestIdAndBlankErrorFallback() throws Exception {
        ConsultMessageVo saved = new ConsultMessageVo(
                10L, 40L, 7L, ConsultSenderRole.USER, "小七", null,
                ConsultMsgType.IMAGE, "/img.png", 0, 0, null, null, null,
                LocalDateTime.of(2026, 11, 25, 12, 0));
        when(consultService.send(40L, ConsultMsgType.IMAGE, "/img.png")).thenReturn(saved);

        handler.handleTextMessage(wsSession, new TextMessage("""
                {"type":"CHAT","sessionId":40,"msgType":" image ","content":"/img.png"}
                """));
        assertThat(sentPayloads).hasSize(1);
        assertThat(mapper.readTree(sentPayloads.get(0)).get("type").asString()).isEqualTo("MSG");

        sentPayloads.clear();
        when(consultService.send(40L, ConsultMsgType.TEXT, "x")).thenThrow(new BizException("   "));
        handler.handleTextMessage(wsSession, new TextMessage("""
                {"type":"CHAT","sessionId":40,"msgType":"   ","content":"x"}
                """));
        JsonNode err = mapper.readTree(sentPayloads.get(0));
        assertThat(err.get("msg").asString()).isEqualTo("消息未保存，请稍后重试");
        assertThat(err.get("requestId").asString()).isEmpty();
    }

    @Test
    void firstFrameAuthGateRejectsUnauthenticatedInvalidTokenAdminDisabledAndDuplicateAuth() throws Exception {
        List<String> pendingPayloads = new ArrayList<>();
        WebSocketSession pendingWs = mockSession(pendingPayloads);
        handler.afterConnectionEstablished(pendingWs);
        verify(consultService, never()).markDoctorOnline(any(), org.mockito.ArgumentMatchers.anyBoolean());
        assertThat(pendingPayloads).isEmpty();

        handler.handleTextMessage(pendingWs, new TextMessage("{\"type\":\"PING\"}"));
        verify(pendingWs).close(CloseStatus.POLICY_VIOLATION.withReason("unauthenticated"));

        WebSocketSession badJsonWs = mockSession(new ArrayList<>());
        handler.afterConnectionEstablished(badJsonWs);
        handler.handleTextMessage(badJsonWs, new TextMessage("{bad"));
        verify(badJsonWs).close(CloseStatus.POLICY_VIOLATION.withReason("unauthenticated"));

        WebSocketSession emptyTokenWs = mockSession(new ArrayList<>());
        handler.afterConnectionEstablished(emptyTokenWs);
        handler.handleTextMessage(emptyTokenWs, new TextMessage("{\"type\":\"AUTH\",\"token\":\"  \"}"));
        verify(emptyTokenWs).close(CloseStatus.POLICY_VIOLATION.withReason("unauthorized"));

        WebSocketSession missingTokenWs = mockSession(new ArrayList<>());
        handler.afterConnectionEstablished(missingTokenWs);
        handler.handleTextMessage(missingTokenWs, new TextMessage("{\"type\":\"AUTH\"}"));
        verify(missingTokenWs).close(CloseStatus.POLICY_VIOLATION.withReason("unauthorized"));

        WebSocketSession badJwtWs = mockSession(new ArrayList<>());
        handler.afterConnectionEstablished(badJwtWs);
        handler.handleTextMessage(badJwtWs, new TextMessage("{\"type\":\"auth\",\"token\":\"Bearer invalid.jwt\"}"));
        verify(badJwtWs).close(CloseStatus.POLICY_VIOLATION.withReason("unauthorized"));

        LoginUser adminUser = new LoginUser(1L, "admin", "管理员", null, TokenType.ADMIN, UserRole.ADMIN, null, 1, null);
        WebSocketSession adminWs = mockSession(new ArrayList<>());
        handler.afterConnectionEstablished(adminWs);
        handler.handleTextMessage(adminWs, new TextMessage("{\"type\":\"AUTH\",\"token\":\"" + jwtUtils.create(adminUser) + "\"}"));
        verify(adminWs).close(CloseStatus.POLICY_VIOLATION.withReason("forbidden"));

        LoginUser disabledUser = new LoginUser(92L, "dis", "停用", null, TokenType.CLIENT, UserRole.USER, null, 1, null);
        when(accountGuard.active(argThat(u -> u != null && Long.valueOf(92L).equals(u.getId())))).thenReturn(false);
        WebSocketSession disabledWs = mockSession(new ArrayList<>());
        handler.afterConnectionEstablished(disabledWs);
        handler.handleTextMessage(disabledWs, new TextMessage("{\"type\":\"AUTH\",\"token\":\"" + jwtUtils.create(disabledUser) + "\"}"));
        verify(disabledWs).close(CloseStatus.POLICY_VIOLATION.withReason("unauthorized"));

        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"AUTH\",\"token\":\"" + clientToken + "\"}"));
        JsonNode dupErr = mapper.readTree(sentPayloads.get(0));
        assertThat(dupErr.get("type").asString()).isEqualTo("ERROR");
        assertThat(dupErr.get("msg").asString()).contains("无需重复发送 AUTH");
    }

    @Test
    void authTimeoutCap256EarlyDisconnectAndDestroy() throws Exception {
        ConsultPush push = new ConsultPush(registry, mock(ConsultDeliveryGuard.class), mapper);
        ConsultWebSocketHandler shortHandler = new ConsultWebSocketHandler(
                consultService, registry, push, mapper, accountGuard, jwtUtils, 60L);
        ConsultWebSocketHandler timeoutCapHandler = new ConsultWebSocketHandler(
                consultService, registry, push, mapper, accountGuard, jwtUtils, 250L);
        ConsultWebSocketHandler capHandler = new ConsultWebSocketHandler(
                consultService, registry, push, mapper, accountGuard, jwtUtils, 10_000L);
        try {
            CountDownLatch closedLatch = new CountDownLatch(1);
            WebSocketSession timeoutWs = mockSession(new ArrayList<>());
            doAnswer(inv -> {
                closedLatch.countDown();
                return null;
            }).when(timeoutWs).close(any(CloseStatus.class));

            shortHandler.afterConnectionEstablished(timeoutWs);
            assertThat(closedLatch.await(2, TimeUnit.SECONDS)).isTrue();
            ArgumentCaptor<CloseStatus> statusCaptor = ArgumentCaptor.forClass(CloseStatus.class);
            verify(timeoutWs).close(statusCaptor.capture());
            assertThat(statusCaptor.getValue()).isEqualTo(CloseStatus.POLICY_VIOLATION.withReason("auth timeout"));

            WebSocketSession cancelledByAuthWs = mockSession(new ArrayList<>());
            establishAndAuth(shortHandler, cancelledByAuthWs, clientToken, null);
            Thread.sleep(100L);
            verify(cancelledByAuthWs, never()).close(CloseStatus.POLICY_VIOLATION.withReason("auth timeout"));

            List<WebSocketSession> timeoutPooled = new ArrayList<>();
            for (int i = 0; i < 256; i++) {
                WebSocketSession s = mockSession(new ArrayList<>());
                timeoutCapHandler.afterConnectionEstablished(s);
                timeoutPooled.add(s);
            }
            verify(timeoutPooled.get(255), timeout(2_000L))
                    .close(CloseStatus.POLICY_VIOLATION.withReason("auth timeout"));
            WebSocketSession afterTimeoutWs = mockSession(new ArrayList<>());
            timeoutCapHandler.afterConnectionEstablished(afterTimeoutWs);
            verify(afterTimeoutWs, never()).close(any());

            List<WebSocketSession> pooled = new ArrayList<>();
            for (int i = 0; i < 256; i++) {
                WebSocketSession s = mockSession(new ArrayList<>());
                capHandler.afterConnectionEstablished(s);
                pooled.add(s);
            }
            verify(pooled.get(255), never()).close(any());
            WebSocketSession overflowWs = mockSession(new ArrayList<>());
            capHandler.afterConnectionEstablished(overflowWs);
            verify(overflowWs).close(CloseStatus.POLICY_VIOLATION.withReason("too many pending sessions"));

            capHandler.afterConnectionClosed(pooled.get(0), CloseStatus.NORMAL);
            WebSocketSession slotReclaimedWs = mockSession(new ArrayList<>());
            capHandler.afterConnectionEstablished(slotReclaimedWs);
            verify(slotReclaimedWs, never()).close(any());

            capHandler.handleTextMessage(pooled.get(1), new TextMessage("{\"type\":\"AUTH\",\"token\":\"bad\"}"));
            WebSocketSession afterFailReclaimedWs = mockSession(new ArrayList<>());
            capHandler.afterConnectionEstablished(afterFailReclaimedWs);
            verify(afterFailReclaimedWs, never()).close(any());

            capHandler.handleTextMessage(pooled.get(2), new TextMessage("{\"type\":\"AUTH\",\"token\":\"" + clientToken + "\"}"));
            WebSocketSession afterSuccessReclaimedWs = mockSession(new ArrayList<>());
            capHandler.afterConnectionEstablished(afterSuccessReclaimedWs);
            verify(afterSuccessReclaimedWs, never()).close(any());

            WebSocketSession destroyPendingWs = mockSession(new ArrayList<>());
            shortHandler.afterConnectionEstablished(destroyPendingWs);
            shortHandler.destroy();
            Thread.sleep(100L);
            verify(destroyPendingWs, never()).close(CloseStatus.POLICY_VIOLATION.withReason("auth timeout"));
            shortHandler.handleTextMessage(destroyPendingWs, new TextMessage("{\"type\":\"AUTH\",\"token\":\"" + clientToken + "\"}"));
            verify(destroyPendingWs).close(CloseStatus.POLICY_VIOLATION.withReason("unauthenticated"));
        } finally {
            shortHandler.destroy();
            timeoutCapHandler.destroy();
            capHandler.destroy();
        }
    }

    @Test
    void disconnectDuringBlockingAccountGuardNeverRegistersZombieOrMarksDoctorOnline() throws Exception {
        LoginUser raceDoc = new LoginUser(95L, "raceDoc", "并发医生", null, TokenType.ADMIN, UserRole.DOCTOR, 95L, 1, null);
        String raceToken = jwtUtils.create(raceDoc);
        CountDownLatch enteredGuard = new CountDownLatch(1);
        CountDownLatch releaseGuard = new CountDownLatch(1);

        when(accountGuard.active(argThat(u -> u != null && Long.valueOf(95L).equals(u.getId()))))
                .thenAnswer(inv -> {
                    enteredGuard.countDown();
                    releaseGuard.await(3, TimeUnit.SECONDS);
                    return true;
                });

        List<String> racePayloads = new ArrayList<>();
        WebSocketSession raceWs = mockSession(racePayloads);
        handler.afterConnectionEstablished(raceWs);

        Thread authThread = new Thread(() -> {
            try {
                handler.handleTextMessage(raceWs, new TextMessage("{\"type\":\"AUTH\",\"token\":\"" + raceToken + "\"}"));
            } catch (Exception ignored) {
                // 原因: 测试线程仅驱动阻塞鉴权流程
            }
        });
        authThread.start();
        assertThat(enteredGuard.await(2, TimeUnit.SECONDS)).isTrue();

        handler.handleTextMessage(raceWs, new TextMessage("{\"type\":\"AUTH\",\"token\":\"" + raceToken + "\"}"));
        verify(raceWs, never()).close(any());

        handler.afterConnectionClosed(raceWs, CloseStatus.NORMAL);
        releaseGuard.countDown();
        authThread.join(2000);

        assertThat(registry.find(ConsultSocketRegistry.keyOf(raceDoc))).isNull();
        verify(consultService, never()).markDoctorOnline(95L, true);
        assertThat(racePayloads).isEmpty();

        CountDownLatch enteredClosedOpenCheck = new CountDownLatch(1);
        CountDownLatch releaseClosedOpenCheck = new CountDownLatch(1);
        LoginUser closedDoc = new LoginUser(96L, "raceDoc2", "并发医生2", null, TokenType.ADMIN, UserRole.DOCTOR, 96L, 1, null);
        String closedToken = jwtUtils.create(closedDoc);
        when(accountGuard.active(argThat(u -> u != null && Long.valueOf(96L).equals(u.getId()))))
                .thenAnswer(inv -> {
                    enteredClosedOpenCheck.countDown();
                    releaseClosedOpenCheck.await(3, TimeUnit.SECONDS);
                    return true;
                });
        List<String> closedCheckPayloads = new ArrayList<>();
        WebSocketSession closedOpenWs = mockSession(closedCheckPayloads);
        handler.afterConnectionEstablished(closedOpenWs);
        Thread authThread2 = new Thread(() -> {
            try {
                handler.handleTextMessage(closedOpenWs, new TextMessage("{\"type\":\"AUTH\",\"token\":\"" + closedToken + "\"}"));
            } catch (Exception ignored) {
                // 原因: 测试线程仅驱动阻塞鉴权流程
            }
        });
        authThread2.start();
        assertThat(enteredClosedOpenCheck.await(2, TimeUnit.SECONDS)).isTrue();
        when(closedOpenWs.isOpen()).thenReturn(false);
        releaseClosedOpenCheck.countDown();
        authThread2.join(2000);
        assertThat(registry.find(ConsultSocketRegistry.keyOf(closedDoc))).isNull();
        verify(consultService, never()).markDoctorOnline(96L, true);
        assertThat(closedCheckPayloads).isEmpty();
    }

    private static void establishAndAuth(ConsultWebSocketHandler h, WebSocketSession ws,
                                         String token, Long sessionId) throws Exception {
        h.afterConnectionEstablished(ws);
        String payload = sessionId == null
                ? "{\"type\":\"AUTH\",\"token\":\"" + token + "\"}"
                : "{\"type\":\"AUTH\",\"token\":\"" + token + "\",\"sessionId\":" + sessionId + "}";
        h.handleTextMessage(ws, new TextMessage(payload));
    }

    private static WebSocketSession mockSession(List<String> payloads) throws Exception {
        WebSocketSession ws = mock(WebSocketSession.class);
        String id = "ws-" + SESSION_SEQ.incrementAndGet();
        when(ws.getId()).thenReturn(id);
        when(ws.isOpen()).thenReturn(true);
        Map<String, Object> attrs = new HashMap<>();
        when(ws.getAttributes()).thenReturn(attrs);
        doAnswer(inv -> {
            payloads.add(((TextMessage) inv.getArgument(0)).getPayload());
            return null;
        }).when(ws).sendMessage(any(TextMessage.class));
        return ws;
    }
}
