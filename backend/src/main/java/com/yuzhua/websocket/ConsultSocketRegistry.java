package com.yuzhua.websocket;

import com.yuzhua.consult.ws.DoctorPresenceGateway;
import com.yuzhua.security.LoginUser;
import lombok.Getter;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.WebSocketSession;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

@Component
public class ConsultSocketRegistry implements DoctorPresenceGateway {

    private final Map<String, Conn> conns = new ConcurrentHashMap<>();

    @Getter
    @RequiredArgsConstructor
    public static class Conn {
        private final String key;
        private final String generation = java.util.UUID.randomUUID().toString();
        private final LoginUser user;
        private final @Nullable WebSocketSession ws;
        private final Set<Long> rooms = ConcurrentHashMap.newKeySet();
    }

    public static String keyOf(LoginUser u) {
        String typ = u.getTyp() == null ? "UNKNOWN" : u.getTyp().code();
        return u.getWorkspaceId() + ":" + typ + ":" + u.getId();
    }

    public @Nullable Conn open(Conn conn) {
        return conns.put(conn.getKey(), conn);
    }

    public @Nullable Conn close(String key, Conn conn) {
        return conns.remove(key, conn) ? conn : null;
    }

    public @Nullable Conn find(String key) {
        return conns.get(key);
    }

    public void join(Conn conn, Long roomId) {
        conn.getRooms().add(roomId);
    }

    public boolean leaveRoom(Conn conn, Long roomId) {
        return conn.getRooms().remove(roomId);
    }

    List<Conn> snapshot() {
        return List.copyOf(conns.values());
    }

    public List<Conn> inRoom(Long roomId) {
        List<Conn> out = new ArrayList<>();
        for (Conn c : conns.values()) {
            if (c.getRooms().contains(roomId)) {
                out.add(c);
            }
        }
        return out;
    }

    @Override
    public boolean doctorConnected(Long doctorId) {
        return conns.values().stream().anyMatch(c ->
                c.getUser().isDoctor() && doctorId.equals(c.getUser().getDoctorId()));
    }
}
