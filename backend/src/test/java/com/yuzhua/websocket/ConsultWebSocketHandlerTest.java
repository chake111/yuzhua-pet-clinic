package com.yuzhua.websocket;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.yuzhua.consult.ws.ConsultWsServerFrame;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.ConsultSenderRole;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.security.AccountGuard;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.WsHandshakeInterceptor;
import com.yuzhua.service.ConsultService;
import com.yuzhua.vo.ConsultMessageVo;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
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
}
