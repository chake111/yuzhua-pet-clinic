package com.yuzhua.websocket;

import com.yuzhua.consult.ws.ConsultWsServerFrame;
import com.yuzhua.consult.ws.ConsultWsServerFrame.*;
import com.yuzhua.coordination.RedisLink;
import com.yuzhua.coordination.RedisPresence;
import com.yuzhua.coordination.RedisPresence.Action;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.ConsultSenderRole;
import com.yuzhua.domain.enums.ConsultSessionStatus;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.entity.ConsultMessage;
import com.yuzhua.mapper.ConsultMessageMapper;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.LoginUser;
import com.yuzhua.vo.ConsultMessageVo;
import com.yuzhua.websocket.ConsultDeliveryGuard.Decision;
import com.yuzhua.websocket.ConsultRelay.Event;
import com.yuzhua.websocket.ConsultSocketRegistry.Conn;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ConsultRelayTest {
    private static final String CHANNEL = "yz:ws:consult:v1";
    private static final long ROOM = 38L;
    private final RedisLink redis = mock(RedisLink.class);
    private final RedisPresence leases = mock(RedisPresence.class);
    private final ConsultSocketRegistry registry = new ConsultSocketRegistry();
    private final ConsultDeliveryGuard guard = mock(ConsultDeliveryGuard.class);
    private final ConsultMessageMapper messages = mock(ConsultMessageMapper.class);
    private final JsonMapper json = JsonMapper.builder().build();
    private final WebSocketSession socket = mock(WebSocketSession.class);
    private final ConsultPush push = new ConsultPush(registry, guard, json);
    private final ConsultRelay relay = new ConsultRelay(redis, leases, registry, new ObjectProvider<>() {
        @Override public ConsultPush getObject() { return push; }
    }, messages, json);
    private Conn local;

    private Conn connection(long workspace, WebSocketSession ws) {
        LoginUser doctor = new LoginUser(10L, "test", "医生", null, TokenType.ADMIN, UserRole.DOCTOR, 3L, 1, null);
        doctor.setWorkspaceId(workspace);
        doctor.setClinicId(2L);
        Conn c = new Conn(ConsultSocketRegistry.keyOf(doctor), doctor, ws);
        registry.open(c);
        registry.join(c, ROOM);
        return c;
    }

    @BeforeEach
    void prepare() {
        local = connection(5, socket);
        when(socket.isOpen()).thenReturn(true);
        when(guard.checkBusiness(local.getUser(), ROOM)).thenAnswer(invocation -> {
            assertThat(ClinicContext.workspaceId()).isEqualTo(5L);
            assertThat(ClinicContext.clinicId()).isEqualTo(2L);
            return Decision.OK;
        });
    }

    @AfterEach
    void cleanup() {
        relay.stop();
        ClinicContext.clear();
    }

    private Event event(ConsultWsServerFrame frame) {
        return new Event("other", 5, ROOM, null, null, frame);
    }

    @Test
    void rechecksSourceMessageAndRejectsHiddenChangedAndWrongRoomPayloads() throws IOException {
        ConsultMessage source = new ConsultMessage();
        source.setSessionId(ROOM);
        source.setMsgType(ConsultMsgType.IMAGE);
        source.setContent("synthetic");
        source.setHidden(1);
        when(messages.selectById(43L)).thenReturn(source);
        var image = new ConsultMessageVo(43L, ROOM, 1L, ConsultSenderRole.USER, null, null,
                ConsultMsgType.IMAGE, "synthetic", 0, 0, null, null, null, null);
        var msg = event(new MsgFrame(image));
        relay.receive(msg);
        source.setHidden(0);
        source.setContent("changed");
        relay.receive(msg);
        source.setContent(image.content());
        source.setSessionId(39L);
        relay.receive(msg);
        relay.receive(event(new AckFrame(ROOM, "request", image)));
        relay.receive(event(new SessionFrame(39L, ConsultSessionStatus.ACTIVE, null, null)));
        relay.receive(event(new MessageVisibilityFrame(39L, 43L, 0, image)));
        verify(socket, never()).sendMessage(any());
        source.setSessionId(ROOM);
        relay.receive(msg);
        relay.receive(event(new MessageVisibilityFrame(ROOM, 43L, 0, image)));
        relay.receive(event(new SessionFrame(ROOM, ConsultSessionStatus.ACTIVE, null, image)));
        verify(socket, times(3)).sendMessage(any());
        assertThat(ClinicContext.clinicId()).isNull();
    }

    @Test
    void skipsExcludedRecipientAndOtherWorkspacesAndEvictsOnModeration() throws IOException {
        var outsider = mock(WebSocketSession.class);
        var untouched = connection(8, outsider);
        var online = new PresenceFrame(ROOM, true);
        relay.receive(new Event("other", 5, ROOM, local.getKey(), null, online));
        relay.receive(new Event("other", 5, null, null, null, online));
        relay.receive(new Event("other", 0, ROOM, null, null, online));
        verify(socket, never()).sendMessage(any());
        relay.receive(event(online));
        relay.receive(event(new ReadReceiptFrame(ROOM, ConsultSenderRole.USER, List.of(9L))));
        when(guard.checkParticipant(local.getUser(), ROOM)).thenReturn(Decision.OK);
        relay.receive(event(new ModerationFrame(ROOM, ConsultModerationStatus.VIOLATION)));
        relay.receive(event(online));
        verify(socket, times(3)).sendMessage(any());
        verify(outsider, never()).sendMessage(any());
        assertThat(registry.inRoom(ROOM)).containsExactly(untouched);
    }

    @Test
    void forgedReplacementDoesNotCloseAnotherGenerationOrWorkspace() throws IOException {
        relay.receive(new Event("other", 5, null, local.getKey(), "prior", null));
        relay.receive(new Event("other", 6, null, local.getKey(), local.getGeneration(), null));
        verify(socket, never()).close(any());
        relay.receive(new Event("other", 5, null, local.getKey(), local.getGeneration(), null));
        verify(socket).close(CloseStatus.NORMAL.withReason("replaced"));
    }

    @Test
    void heartbeatExpiresOrIsReplacedWithoutClaimingOldLease() throws IOException {
        when(leases.update(5, local.getKey(), local.getGeneration(), 3L, Action.TOUCH))
                .thenReturn("expired", "stale", local.getGeneration());
        assertThat(relay.lease(local, Action.TOUCH)).isFalse();
        verify(socket).close(CloseStatus.GOING_AWAY.withReason("resync"));
        assertThat(relay.lease(local, Action.TOUCH)).isFalse();
        verify(socket).close(CloseStatus.NORMAL.withReason("replaced"));
        assertThat(relay.lease(local, Action.TOUCH)).isTrue();
        when(leases.update(5, local.getKey(), local.getGeneration(), 3L, Action.OPEN)).thenReturn("other");
        assertThat(relay.lease(local, Action.OPEN)).isTrue();
        verify(redis).execute(any());
        ClinicContext.set(5, 2L);
        when(leases.onlineDoctors(5)).thenReturn(Set.of(3L));
        assertThat(relay.doctorConnected(3L, false)).isTrue();
        assertThat(relay.doctorConnected(4L, true)).isFalse();
    }

    @Test
    void recoversFromMalformedPubSubAndRequestsHistoryOnResubscribe() throws IOException {
        relay.message("notifications", json.writeValueAsString(event(new PresenceFrame(ROOM, false))));
        relay.message(CHANNEL, "malformed");
        relay.message(CHANNEL, json.writeValueAsString(event(new PresenceFrame(ROOM, true))));
        verify(socket, timeout(5000)).sendMessage(any());
        var idle = mock(WebSocketSession.class);
        var inactive = connection(6, idle);
        registry.leaveRoom(inactive, ROOM);
        relay.subscribed(CHANNEL, 1L);
        verify(socket, timeout(5000)).close(CloseStatus.GOING_AWAY.withReason("resync"));
        verify(idle, never()).close(any());
        verify(socket, times(1)).sendMessage(any());
    }

    @Test
    void transientErrorsDoNotEvictHealthyMembersOrAbortLocalNotification() throws IOException {
        doThrow(new org.springframework.dao.DataAccessResourceFailureException("temporary"))
                .doReturn(Decision.OK).when(guard).checkBusiness(local.getUser(), ROOM);
        relay.receive(event(new PresenceFrame(ROOM, true)));
        relay.receive(event(new PresenceFrame(ROOM, true)));
        verify(socket, times(1)).sendMessage(any());
        when(redis.execute(any())).thenThrow(new IllegalStateException("temporary"));
        relay.publish(ROOM, new PresenceFrame(ROOM, true), null);
        doThrow(new IOException("closed")).when(socket).close(any());
        relay.receive(new Event("other", 5, null, local.getKey(), local.getGeneration(), null));
        verify(socket).close(any());
    }
}
