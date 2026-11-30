package com.yuzhua.websocket;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.yuzhua.common.BizException;
import com.yuzhua.consult.ws.ConsultWsServerFrame;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.ConsultSenderRole;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.security.AccountGuard;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.security.WsHandshakeInterceptor;
import com.yuzhua.service.ConsultService;
import com.yuzhua.vo.ConsultMessageVo;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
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
import java.util.stream.LongStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ConsultWebSocketHandlerTest {

    private JsonMapper mapper;
    private ConsultService consultService;
    private ConsultSocketRegistry registry;
    private AccountGuard accountGuard;
    private ConsultWebSocketHandler handler;
    private List<String> sentPayloads;
    private WebSocketSession wsSession;

    @BeforeEach
    void setUp() throws Exception {
        mapper = JsonMapper.builder()
                .changeDefaultPropertyInclusion(v -> v.withValueInclusion(JsonInclude.Include.NON_NULL))
                .build();
        consultService = mock(ConsultService.class);
        registry = new ConsultSocketRegistry();
        accountGuard = mock(AccountGuard.class);
        ConsultDeliveryGuard deliveryGuard = mock(ConsultDeliveryGuard.class);
        when(deliveryGuard.checkAccount(any())).thenReturn(ConsultDeliveryGuard.Decision.OK);
        when(deliveryGuard.checkBusiness(any(), any())).thenReturn(ConsultDeliveryGuard.Decision.OK);
        ConsultPush push = new ConsultPush(registry, deliveryGuard, mapper);
        handler = new ConsultWebSocketHandler(consultService, registry, push, mapper, accountGuard);

        LoginUser user = new LoginUser(7L, "user7", "小七", null, TokenType.CLIENT, UserRole.USER, null, 1, null);
        when(accountGuard.active(user)).thenReturn(true);

        sentPayloads = new ArrayList<>();
        wsSession = mock(WebSocketSession.class);
        Map<String, Object> attrs = new HashMap<>();
        attrs.put(WsHandshakeInterceptor.ATTR_USER, user);
        when(wsSession.getAttributes()).thenReturn(attrs);
        doAnswer(inv -> {
            TextMessage tm = inv.getArgument(0);
            sentPayloads.add(tm.getPayload());
            return null;
        }).when(wsSession).sendMessage(any(TextMessage.class));

        handler.afterConnectionEstablished(wsSession);
        sentPayloads.clear();
    }

    @AfterEach
    void tearDown() {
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
        when(consultService.send(12L, ConsultMsgType.TEXT, "你好")).thenReturn(saved);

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
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"ping\"}"));
        JsonNode pong = mapper.readTree(sentPayloads.get(0));
        assertEquals("PONG", pong.get("type").asString());

        sentPayloads.clear();
        when(consultService.recent(15L, 20)).thenReturn(List.of());
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"subscribe\",\"sessionId\":\"15\"}"));
        assertEquals("HISTORY", mapper.readTree(sentPayloads.get(0)).get("type").asString());
        assertEquals("PRESENCE", mapper.readTree(sentPayloads.get(1)).get("type").asString());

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
        when(accountGuard.active(docUser)).thenReturn(true);
        WebSocketSession docWs = mock(WebSocketSession.class);
        Map<String, Object> docAttrs = new HashMap<>();
        docAttrs.put(WsHandshakeInterceptor.ATTR_USER, docUser);
        when(docWs.getAttributes()).thenReturn(docAttrs);
        List<String> docPayloads = new ArrayList<>();
        doAnswer(inv -> {
            docPayloads.add(((TextMessage) inv.getArgument(0)).getPayload());
            return null;
        }).when(docWs).sendMessage(any(TextMessage.class));

        handler.afterConnectionEstablished(docWs);
        verify(consultService).markDoctorOnline(1L, true);
        when(consultService.recent(16L, 20)).thenReturn(List.of());
        handler.handleTextMessage(docWs, new TextMessage("{\"type\":\"SUBSCRIBE\",\"sessionId\":16}"));

        docPayloads.clear();
        when(consultService.markRead(16L)).thenReturn(List.of(101L));
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"READ\",\"sessionId\":16}"));
        assertEquals("READ", mapper.readTree(docPayloads.get(0)).get("type").asString());

        handler.afterConnectionClosed(docWs, CloseStatus.NORMAL);
        verify(consultService).markDoctorOnline(1L, false);

        when(accountGuard.active(any())).thenReturn(false);
        sentPayloads.clear();
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"PING\"}"));
        assertEquals("ERROR", mapper.readTree(sentPayloads.get(0)).get("type").asString());
        verify(wsSession).close(any(CloseStatus.class));
    }

    @Test
    void connectionReplacementAutoSubscribeAndStaleCloseIsolation() throws Exception {
        LoginUser docUser = new LoginUser(77L, "doc77", "李医生", null, TokenType.ADMIN, UserRole.DOCTOR, 5L, 1, null);
        when(accountGuard.active(docUser)).thenReturn(true);
        when(consultService.recent(21L, 20)).thenReturn(List.of());

        List<String> firstPayloads = new ArrayList<>();
        WebSocketSession firstWs = sessionWith(docUser, 21L, firstPayloads);
        handler.afterConnectionEstablished(firstWs);

        assertThat(firstPayloads).hasSize(3);
        assertThat(mapper.readTree(firstPayloads.get(0)).get("type").asString()).isEqualTo("READY");
        assertThat(mapper.readTree(firstPayloads.get(0)).get("name").asString()).isEqualTo("李医生");
        assertThat(mapper.readTree(firstPayloads.get(1)).get("type").asString()).isEqualTo("HISTORY");
        assertThat(mapper.readTree(firstPayloads.get(2)).get("type").asString()).isEqualTo("PRESENCE");
        assertThat(mapper.readTree(firstPayloads.get(2)).get("doctorOnline").asBoolean()).isTrue();
        assertThat(UserContext.get()).isNull();

        List<String> secondPayloads = new ArrayList<>();
        WebSocketSession secondWs = sessionWith(docUser, null, secondPayloads);
        doThrow(new IOException("close fail")).when(firstWs).close(any());

        handler.afterConnectionEstablished(secondWs);
        verify(firstWs).close(CloseStatus.NORMAL.withReason("replaced"));

        handler.afterConnectionClosed(firstWs, CloseStatus.NORMAL);
        verify(consultService, never()).markDoctorOnline(5L, false);
        assertThat(registry.find(ConsultSocketRegistry.keyOf(docUser))).isNotNull();

        handler.afterConnectionClosed(mock(WebSocketSession.class), CloseStatus.NORMAL);
    }

    @Test
    void inboundValidationAndBatchedReadReceipts() throws Exception {
        handler.handleTextMessage(mock(WebSocketSession.class), new TextMessage("{\"type\":\"PING\"}"));
        assertThat(sentPayloads).isEmpty();

        handler.handleTextMessage(wsSession, new TextMessage("[1,2,3]"));
        assertThat(mapper.readTree(sentPayloads.get(0)).get("type").asString()).isEqualTo("ERROR");

        sentPayloads.clear();
        handler.handleTextMessage(wsSession, new TextMessage(
                "{\"type\":\"READ\",\"sessionId\":\"abc\",\"requestId\":\"r1\"}"));
        handler.handleTextMessage(wsSession, new TextMessage(
                "{\"type\":\"SUBSCRIBE\",\"sessionId\":\"99999999999999999999999\",\"requestId\":\"r2\"}"));
        assertThat(sentPayloads).hasSize(2);
        assertThat(mapper.readTree(sentPayloads.get(0)).get("requestId").asString()).isEqualTo("r1");
        assertThat(mapper.readTree(sentPayloads.get(1)).get("requestId").asString()).isEqualTo("r2");

        LoginUser docUser = new LoginUser(88L, "doc1", "王医生", null, TokenType.ADMIN, UserRole.DOCTOR, 1L, 1, null);
        when(accountGuard.active(docUser)).thenReturn(true);
        List<String> docPayloads = new ArrayList<>();
        WebSocketSession docWs = sessionWith(docUser, 30L, docPayloads);
        when(consultService.recent(30L, 20)).thenReturn(List.of());
        handler.afterConnectionEstablished(docWs);

        docPayloads.clear();
        when(consultService.markRead(30L)).thenReturn(List.of());
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"READ\",\"sessionId\":30}"));
        assertThat(docPayloads).hasSize(1);
        assertThat(mapper.readTree(docPayloads.get(0)).get("readMessageIds")).isEmpty();

        docPayloads.clear();
        List<Long> bulkIds = LongStream.rangeClosed(1L, 205L).boxed().toList();
        when(consultService.markRead(30L)).thenReturn(bulkIds);
        handler.handleTextMessage(wsSession, new TextMessage("{\"type\":\"READ\",\"sessionId\":30}"));
        assertThat(docPayloads).hasSize(2);
        assertThat(mapper.readTree(docPayloads.get(0)).get("readMessageIds")).hasSize(200);
        assertThat(mapper.readTree(docPayloads.get(1)).get("readMessageIds")).hasSize(5);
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

    private static WebSocketSession sessionWith(LoginUser user, Long autoSid, List<String> payloads)
            throws Exception {
        WebSocketSession ws = mock(WebSocketSession.class);
        Map<String, Object> attrs = new HashMap<>();
        attrs.put(WsHandshakeInterceptor.ATTR_USER, user);
        if (autoSid != null) {
            attrs.put(WsHandshakeInterceptor.ATTR_SESSION_ID, autoSid);
        }
        when(ws.getAttributes()).thenReturn(attrs);
        doAnswer(inv -> {
            payloads.add(((TextMessage) inv.getArgument(0)).getPayload());
            return null;
        }).when(ws).sendMessage(any(TextMessage.class));
        return ws;
    }
}
