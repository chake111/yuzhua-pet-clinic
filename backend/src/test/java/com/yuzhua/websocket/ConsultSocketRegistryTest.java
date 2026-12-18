package com.yuzhua.websocket;

import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.security.LoginUser;
import com.yuzhua.websocket.ConsultSocketRegistry.Conn;
import org.junit.jupiter.api.Test;

import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;

class ConsultSocketRegistryTest {

    private static LoginUser user() {
        LoginUser u = new LoginUser();
        u.setId(1L);
        u.setTyp(TokenType.CLIENT);
        return u;
    }

    @Test
    void closingStaleConnectionKeepsNewRegistration() {
        ConsultSocketRegistry registry = new ConsultSocketRegistry();
        Conn old = new Conn(ConsultSocketRegistry.keyOf(user()), user(), null);
        Conn fresh = new Conn(ConsultSocketRegistry.keyOf(user()), user(), null);

        registry.open(old);
        assertSame(old, registry.open(fresh), "顶号时应返回被替换的旧连接");

        assertNull(registry.close(old.getKey(), old));
        assertSame(fresh, registry.find(old.getKey()), "新连接必须仍在登记表中");

        assertSame(fresh, registry.close(fresh.getKey(), fresh));
        assertNull(registry.find(fresh.getKey()));
    }

    @Test
    void closingTwiceIsIdempotent() {
        ConsultSocketRegistry registry = new ConsultSocketRegistry();
        Conn conn = new Conn(ConsultSocketRegistry.keyOf(user()), user(), null);
        registry.open(conn);
        assertSame(conn, registry.close(conn.getKey(), conn));
        assertNull(registry.close(conn.getKey(), conn), "重复关闭不应返回连接，否则会重复广播离线");
    }

    @Test
    void concurrentOpenAndCloseKeepsTheNewConnectionUnderStress() throws Exception {
        for (int round = 0; round < 300; round++) {
            ConsultSocketRegistry registry = new ConsultSocketRegistry();
            LoginUser user = user();
            String key = ConsultSocketRegistry.keyOf(user);
            Conn old = new Conn(key, user, null);
            Conn fresh = new Conn(key, user, null);
            registry.open(old);

            CyclicBarrier gate = new CyclicBarrier(2);
            AtomicReference<Throwable> failure = new AtomicReference<>();
            Thread closer = new Thread(() -> run(gate, failure, () -> registry.close(key, old)));
            Thread opener = new Thread(() -> run(gate, failure, () -> registry.open(fresh)));
            closer.start();
            opener.start();
            closer.join();
            opener.join();

            assertNull(failure.get(), "第 " + round + " 轮线程异常：" + failure.get());
            assertSame(fresh, registry.find(key), "第 " + round + " 轮：新连接被旧连接的注销删掉了");
        }
    }

    private static void run(CyclicBarrier gate, AtomicReference<Throwable> failure, Runnable action) {
        try {
            gate.await();
            action.run();
        } catch (Throwable e) {
            failure.compareAndSet(null, e);
        }
    }
}
