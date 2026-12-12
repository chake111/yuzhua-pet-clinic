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

/**
 * 在线连接登记表。
 *
 * 本节点维护真实连接。Redis 负责跨节点代次和在线租约。
 * 一个账号只保留一条连接：同一账号重复连接时后来者顶掉前者
 * （前端刷新页面就会重连，两条连接会让消息重复推送）。
 */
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

    /** 生成账号维度连接键（供 {@link #open} 顶替旧连接并防跨端碰撞）；{@code typ} 为空回退 {@code "UNKNOWN"}，{@code id} 须非空以免碰撞成 {@code typ + ":null"}。 */
    public static String keyOf(LoginUser u) {
        String typ = u.getTyp() == null ? "UNKNOWN" : u.getTyp().code();
        return u.getWorkspaceId() + ":" + typ + ":" + u.getId();
    }

    /** 原子替换同账号键的映射（非幂等，重复登记必顶替前连接）；仅返回旧连接而不关闭，调用方须主动关闭以防重复推送。 */
    public @Nullable Conn open(Conn conn) {
        return conns.put(conn.getKey(), conn);
    }

    /**
     * 注销。只有当前登记的确实是要关的那条才生效。
     *
     * <p>必须用 {@code remove(key, value)} 的条件删除，不能"先 get 比较、再 remove(key)"：
     * 两步之间若新连接完成登记，后一步会把新连接删掉，而新连接自己毫无察觉——
     * 表现是握手成功、READY 也到了，之后却收不到任何广播，医生在线状态也会判错。
     * 条件删除把比较与删除合成一个原子操作。
     */
    public @Nullable Conn close(String key, Conn conn) {
        return conns.remove(key, conn) ? conn : null;
    }

    /** 按连接键查询当前有效连接，不存在时返回 null。 */
    public @Nullable Conn find(String key) {
        return conns.get(key);
    }

    /** 幂等登记连接订阅的会话房间（并发 Set）；不做权限核验，调用方须在入房前校验成员归属。 */
    public void join(Conn conn, Long roomId) {
        conn.getRooms().add(roomId);
    }

    /**
     * 清退单条连接的一个房间订阅，连接本身与其他房间保留。
     * 会话被处置后旧订阅不能再收到正文；同一个账号其他合法会话不受影响。
     */
    public boolean leaveRoom(Conn conn, Long roomId) {
        return conn.getRooms().remove(roomId);
    }

    List<Conn> snapshot() {
        return List.copyOf(conns.values());
    }

    /** 返回当前订阅了指定会话房间的连接快照列表。 */
    public List<Conn> inRoom(Long roomId) {
        List<Conn> out = new ArrayList<>();
        for (Conn c : conns.values()) {
            if (c.getRooms().contains(roomId)) {
                out.add(c);
            }
        }
        return out;
    }

    /** 这位医生还挂着活动连接吗（多标签页/顶号时不能误判成离线） */
    @Override
    public boolean doctorConnected(Long doctorId) {
        return conns.values().stream().anyMatch(c ->
                c.getUser().isDoctor() && doctorId.equals(c.getUser().getDoctorId()));
    }
}
