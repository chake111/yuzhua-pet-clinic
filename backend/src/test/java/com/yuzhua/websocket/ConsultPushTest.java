package com.yuzhua.websocket;

import com.yuzhua.consult.ws.ConsultWsServerFrame;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.security.LoginUser;
import com.yuzhua.websocket.ConsultDeliveryGuard.Decision;
import com.yuzhua.websocket.ConsultSocketRegistry.Conn;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ConsultPushTest {

    private static final long SESSION_ID = 88L;
    private static final long USER_ID = 7L;

    private ConsultSocketRegistry registry;
    private ConsultDeliveryGuard guard;
    private ConsultPush push;
    private LoginUser user;

    @BeforeEach
    void setUp() {
        registry = new ConsultSocketRegistry();
        guard = mock(ConsultDeliveryGuard.class);
        push = new ConsultPush(registry, guard, JsonMapper.builder().build());
        user = new LoginUser(USER_ID, "u7", "U7", null, TokenType.CLIENT, UserRole.USER, null, 1, null);
    }

    @AfterEach
    void tearDown() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void pushWithoutTransactionSendsImmediatelyAndHandlesDecisions() throws Exception {
        WebSocketSession wsOk = mock(WebSocketSession.class);
        WebSocketSession wsDenied = mock(WebSocketSession.class);
        Conn connOk = openJoined("u1", wsOk);
        Conn connDenied = openJoined("u2", wsDenied);
        Conn connNoWs = openJoined("u3", null);

        when(guard.checkBusiness(user, SESSION_ID))
                .thenReturn(Decision.OK)
                .thenReturn(Decision.SESSION_DENIED);

        ConsultWsServerFrame frame = new ConsultWsServerFrame.PongFrame();
        push.push(SESSION_ID, frame);

        verify(wsOk).sendMessage(any(TextMessage.class));
        verify(wsDenied, never()).sendMessage(any());
        assertThat(registry.inRoom(SESSION_ID)).containsExactly(connOk, connNoWs);
        assertThat(connDenied.getRooms()).doesNotContain(SESSION_ID);
    }

    @Test
    void pushInsideTransactionWaitsUntilAfterCommit() throws Exception {
        WebSocketSession ws = mock(WebSocketSession.class);
        openJoined("u1", ws);
        when(guard.checkBusiness(user, SESSION_ID)).thenReturn(Decision.OK);
        TransactionSynchronizationManager.initSynchronization();

        push.push(SESSION_ID, new ConsultWsServerFrame.PongFrame());

        verify(guard, never()).checkBusiness(user, SESSION_ID);
        verify(ws, never()).sendMessage(any());
        for (TransactionSynchronization sync : TransactionSynchronizationManager.getSynchronizations()) {
            sync.afterCommit();
        }
        verify(guard).checkBusiness(user, SESSION_ID);
        verify(ws).sendMessage(any(TextMessage.class));
    }

    @Test
    void pushModerationUsesParticipantCheckAndAlwaysLeavesRoom() throws Exception {
        WebSocketSession wsFailing = mock(WebSocketSession.class);
        WebSocketSession wsInvalid = mock(WebSocketSession.class);
        Conn failingConn = openJoined("u1", wsFailing);
        Conn invalidConn = openJoined("u2", wsInvalid);

        when(guard.checkParticipant(user, SESSION_ID))
                .thenReturn(Decision.OK)
                .thenReturn(Decision.ACCOUNT_INVALID);
        doThrow(new IOException("write failed")).when(wsFailing).sendMessage(any());
        doThrow(new IOException("close failed")).when(wsInvalid).close(any());

        ConsultWsServerFrame.ModerationFrame frame =
                new ConsultWsServerFrame.ModerationFrame(SESSION_ID, ConsultModerationStatus.VIOLATION);

        assertThatCode(() -> push.pushModeration(SESSION_ID, frame)).doesNotThrowAnyException();

        verify(guard, never()).checkBusiness(any(), any());
        verify(wsInvalid).close(CloseStatus.POLICY_VIOLATION.withReason("account disabled"));
        verify(wsInvalid, never()).sendMessage(any());
        assertThat(registry.inRoom(SESSION_ID)).isEmpty();
        assertThat(failingConn.getRooms()).doesNotContain(SESSION_ID);
        assertThat(invalidConn.getRooms()).doesNotContain(SESSION_ID);
    }

    @Test
    void sendControlAndSendHandleNullSessionAccountInvalidAndNullWs() throws Exception {
        WebSocketSession wsOk = mock(WebSocketSession.class);
        WebSocketSession wsInvalid = mock(WebSocketSession.class);
        Conn okConn = new Conn("ok", user, wsOk);
        Conn invalidConn = new Conn("bad", user, wsInvalid);
        Conn noWsConn = new Conn("nullws", user, null);

        when(guard.checkAccount(user))
                .thenReturn(Decision.OK)
                .thenReturn(Decision.ACCOUNT_INVALID);
        when(guard.checkBusiness(user, SESSION_ID)).thenReturn(Decision.ACCOUNT_INVALID);

        push.send(okConn, null, new ConsultWsServerFrame.ReadyFrame("U7"));
        push.send(invalidConn, null, new ConsultWsServerFrame.ReadyFrame("U7"));
        push.sendControl(noWsConn, new ConsultWsServerFrame.PongFrame());

        verify(wsOk).sendMessage(any(TextMessage.class));
        verify(wsInvalid).close(CloseStatus.POLICY_VIOLATION.withReason("account disabled"));
        verify(wsInvalid, never()).sendMessage(any());

        WebSocketSession wsBizInvalid = mock(WebSocketSession.class);
        Conn bizInvalidConn = new Conn("bizbad", user, wsBizInvalid);
        push.send(bizInvalidConn, SESSION_ID, new ConsultWsServerFrame.PongFrame());
        verify(wsBizInvalid).close(CloseStatus.POLICY_VIOLATION.withReason("account disabled"));
    }

    private Conn openJoined(String key, WebSocketSession ws) {
        Conn conn = new Conn(key, user, ws);
        registry.open(conn);
        registry.join(conn, SESSION_ID);
        return conn;
    }
}
