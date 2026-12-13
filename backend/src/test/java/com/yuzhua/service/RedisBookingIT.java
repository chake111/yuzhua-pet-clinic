package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.config.RateLimitConfig;
import com.yuzhua.consult.ws.SlotChanged;
import com.yuzhua.coordination.RedisLink;
import com.yuzhua.coordination.RedisPresence;
import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.dto.AppointmentForm;
import com.yuzhua.dto.ConsultForm;
import com.yuzhua.it.MySqlITSupport;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;

import java.util.Objects;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@DirtiesContext
class RedisBookingIT extends MySqlITSupport {
    private static final GenericContainer<?> CACHE = new GenericContainer<>("redis:7-alpine").withExposedPorts(6379);

    @DynamicPropertySource
    static void cacheProperties(DynamicPropertyRegistry properties) {
        CACHE.start();
        properties.add("YUZHUA_REDIS_ENABLED", () -> true);
        properties.add("YUZHUA_BOOKING_PREDEDUCT", () -> true);
        properties.add("spring.data.redis.host", CACHE::getHost);
        properties.add("spring.data.redis.port", () -> CACHE.getMappedPort(6379));
    }

    @AfterAll
    static void stop() {
        CACHE.stop();
    }

    @Autowired PlatformTransactionManager transactions;
    @Autowired StatsService stats;
    @Autowired DepartmentCache cache;
    @Autowired RedisLink redis;
    @Autowired RedisPresence presence;
    @Autowired BookingCoordination booking;
    @Autowired SlotLedger stock;
    @Autowired DepartmentService departments;
    @Autowired AppointmentService appointments;
    @Autowired ConsultService consult;
    @Autowired ConsultReferralService referrals;

    @BeforeEach
    void prepare() {
        stock.invalidate(new SlotChanged(IT_SCHEDULE_ID));
        UserContext.set(clientUser());
    }

    @AfterEach
    void clear() {
        UserContext.clear();
        ClinicContext.clear();
    }

    @Test
    void matchingRevisionAndTokenAreBothRequiredForCompensation() {
        SlotLedger.Hold first = Objects.requireNonNull(stock.reserve(IT_SCHEDULE_ID));
        assertThat(left()).isEqualTo("19");
        stock.finish(first, SlotLedger.Outcome.ROLLBACK, IT_SCHEDULE_ID);
        stock.finish(first, SlotLedger.Outcome.ROLLBACK, IT_SCHEDULE_ID);
        assertThat(left()).isEqualTo("20");
        SlotLedger.Hold later = Objects.requireNonNull(stock.reserve(IT_SCHEDULE_ID));
        stock.invalidate(new SlotChanged(IT_SCHEDULE_ID));
        SlotLedger.Hold next = Objects.requireNonNull(stock.reserve(IT_SCHEDULE_ID));
        assertThat(next.revision()).isNotEqualTo(later.revision());
        stock.finish(later, SlotLedger.Outcome.REPLAY, IT_SCHEDULE_ID);
        assertThat(left()).isEqualTo("19");
        stock.finish(next, SlotLedger.Outcome.UNKNOWN, IT_SCHEDULE_ID);
        assertThat(left()).isNull();
    }

    private String left() {
        return redis.execute(commands -> commands.hget("yz:stock:1:" + IT_SCHEDULE_ID, "left"));
    }

    @Test
    void resolvesReplaysAndInvalidatesOnCancellationWithoutDecrementingAgain() {
        var form = appointmentForm(FIRST_PET_ID);
        String key = "resolve-9001";
        assertThat(booking.resolve(key)).isNull();
        var created = booking.create(form, key);
        assertThat(left()).isEqualTo("19");
        var restored = Objects.requireNonNull(booking.resolve(key));
        assertThat(restored.id()).isEqualTo(created.id());
        assertThat(restored.orderNo()).isEqualTo(created.orderNo());
        assertThat(restored.payDeadline()).isEqualTo(created.payDeadline());
        assertThat(booking.create(form, key).id()).isEqualTo(created.id());
        assertThat(left()).isEqualTo("19");
        assertThatThrownBy(() -> booking.create(form, "different-9001")).isInstanceOf(BizException.class);
        assertThat(left()).isEqualTo("19");
        appointments.cancelByUser(created.id(), "模拟取消");
        assertThat(left()).isNull();
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=?", IT_SCHEDULE_ID)).isEqualTo(20);
        assertThatThrownBy(() -> booking.resolve(" ")).isInstanceOf(BizException.class);
    }

    @Test
    void remoteReplacementsAndWorkspaceIsolationUseDifferentGenerations() {
        String key = "ADMIN:120";
        assertThat(presence.update(1, key, "one", 2L, RedisPresence.Action.OPEN)).isEmpty();
        assertThat(presence.update(1, key, "two", 2L, RedisPresence.Action.OPEN)).isEqualTo("one");
        assertThat(presence.update(1, key, "one", 2L, RedisPresence.Action.CLOSE)).isEqualTo("stale");
        assertThat(presence.update(1, key, "two", 2L, RedisPresence.Action.TOUCH)).isEqualTo("two");
        assertThat(presence.onlineDoctors(1)).contains(2L);
        assertThat(presence.onlineDoctors(2)).isEmpty();
        assertThat(presence.update(1, key, "two", 2L, RedisPresence.Action.CLOSE)).isEqualTo("two");
        assertThat(presence.update(1, key, "two", 2L, RedisPresence.Action.TOUCH)).isEqualTo("expired");
        assertThat(presence.onlineDoctors(1)).doesNotContain(2L);
        assertThat(departments.listEnabled()).isEqualTo(departments.listEnabled());
    }

    @Test
    void expiredOrBusyStockAlwaysDefersToTheAppointmentTransaction() {
        assertThat(stock.reserve(-1L)).isNull();
        String key = "yz:stock:1:" + IT_SCHEDULE_ID;
        redis.execute(cmd -> cmd.hset(key, "rev", "other-node"));
        assertThat(stock.reserve(IT_SCHEDULE_ID)).isNull();
        redis.execute(cmd -> cmd.hset(key, "left", "0"));
        assertThat(stock.reserve(IT_SCHEDULE_ID)).isNull();
        var order = booking.create(appointmentForm(FIRST_PET_ID), "stale-slot");
        assertThat(order.id()).isNotNull();
        assertThat(left()).isNull();
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=?", IT_SCHEDULE_ID)).isEqualTo(19);
        assertThat(booking.create(appointmentForm(FIRST_PET_ID), "stale-slot").id()).isEqualTo(order.id());
        assertThat(queryInt("SELECT remain_num FROM doctor_schedule WHERE id=?", IT_SCHEDULE_ID)).isEqualTo(19);
    }

    @Test
    void competingTokenIsNotReleasedAndItsExistingOrderCanStillBeRecovered() {
        var form = appointmentForm(FIRST_PET_ID);
        var id = booking.create(form, "repeat-key").id();
        String key = "yz:booking:1:9001:repeat-key";
        redis.execute(cmd -> cmd.setex(key, 30, "other-node"));
        assertThat(booking.create(form, "repeat-key").id()).isEqualTo(id);
        String lock = redis.execute(cmd -> cmd.get(key));
        assertThat(lock).isEqualTo("other-node");
        assertThat(left()).isEqualTo("19");
    }

    @Test
    void malformedCatalogRefreshesAndOnlyEvictsOnceAChangeCommits() {
        String key = "yz:query:department:1";
        redis.execute(cmd -> cmd.setex(key, 30, "bad format"));
        assertThat(departments.listEnabled()).isNotEmpty();
        String refreshed = redis.execute(cmd -> cmd.get(key));
        assertThat(refreshed).startsWith("[");
        var template = new TransactionTemplate(transactions);
        template.executeWithoutResult(status -> {
            cache.evict();
            status.setRollbackOnly();
        });
        String afterRollback = redis.execute(cmd -> cmd.get(key));
        assertThat(afterRollback).isEqualTo(refreshed);
        template.executeWithoutResult(status -> cache.evict());
        String afterCommit = redis.execute(cmd -> cmd.get(key));
        assertThat(afterCommit).isNull();
        departments.listEnabled();
        cache.evict();
        String afterImmediate = redis.execute(cmd -> cmd.get(key));
        assertThat(afterImmediate).isNull();
    }

    @Test
    void onlineStatisticsUseOnlyThisWorkspacesLeases() {
        asDoctor();
        String key = "ADMIN:9002";
        presence.update(2, key, "remote", IT_DOCTOR_ID, RedisPresence.Action.OPEN);
        assertThat(stats.dashboard(1).onlineDoctors()).isZero();
        presence.update(1, key, "here", IT_DOCTOR_ID, RedisPresence.Action.OPEN);
        assertThat(stats.dashboard(1).onlineDoctors()).isEqualTo(1);
        presence.update(1, key, "here", IT_DOCTOR_ID, RedisPresence.Action.CLOSE);
        presence.update(2, key, "remote", IT_DOCTOR_ID, RedisPresence.Action.CLOSE);
        assertThat(stats.dashboard(1).onlineDoctors()).isZero();
    }

    @Test
    void redisLimitCountersAreSharedAcrossNodesAndIndependentOfUploads() {
        var first = new RateLimitConfig(redis);
        var second = new RateLimitConfig(redis);
        var request = new MockHttpServletRequest("POST", "/api/client/appointment");
        var response = new MockHttpServletResponse();
        long minute = System.currentTimeMillis() / 60_000L;
        String prefix = "yz:rate:1:BOOK:" + UserContext.require().getTyp() + ":9001:";
        for (long window : new long[] {minute, minute + 1}) {
            redis.execute(cmd -> cmd.setex(prefix + window, 65, "39"));
        }
        assertThat(first.preHandle(request, response, this)).isTrue();
        // 跨分钟时上一窗口与下一窗口均已使用完额度。
        redis.execute(cmd -> cmd.setex(prefix + (minute + 1), 65, "40"));
        assertThatThrownBy(() -> second.preHandle(request, response, this)).isInstanceOf(BizException.class);
        request.setRequestURI("/api/common/upload/presign");
        assertThat(second.preHandle(request, response, this)).isTrue();
    }

    @Test
    void failedRedisCommandsOpenCircuitBeforeTheNextAttempt() {
        RedisLink separate = new RedisLink(true, CACHE.getHost(), CACHE.getMappedPort(6379), "");
        try {
            String pong = separate.execute(cmd -> cmd.ping());
            assertThat(pong).isEqualTo("PONG");
            String result = separate.execute(cmd -> {
                throw new io.lettuce.core.RedisCommandTimeoutException("simulated timeout");
            });
            assertThat(result).isNull();
            String skipped = separate.execute(cmd -> {
                throw new AssertionError("冷却期间执行了迟到操作");
            });
            assertThat(skipped).isNull();
        } finally {
            separate.stop();
        }
    }

    private void asDoctor() {
        LoginUser doctor = new LoginUser(9002L, "itdoc", "测试医生", null, TokenType.ADMIN,
                UserRole.DOCTOR, IT_DOCTOR_ID, 1, null);
        doctor.setClinicId(1L);
        UserContext.set(doctor);
        ClinicContext.set(1L, 1L);
    }

    @Test
    void deduplicatesSuggestionAndAllowsOnlyAuthorizedSummaryDuringEncounter() {
        jdbc.update("""
                INSERT INTO admin_user (id, username, password, real_name, role, doctor_id, clinic_id)
                VALUES (9002, 'itdoc', ?, '测试医生', 'DOCTOR', ?, 1)
                """, SEED_PASSWORD_HASH, IT_DOCTOR_ID);
        var room = consult.create(new ConsultForm(FIRST_PET_ID, IT_DOCTOR_ID, "模拟问诊", null));
        asDoctor();
        consult.accept(room.id());
        var plain = consult.send(room.id(), ConsultMsgType.SUGGEST, "建议携带既往检查结果");
        assertThat(queryInt("SELECT COUNT(*) FROM consult_referral WHERE id=?", plain.id())).isZero();
        String key = "suggest-1234";
        var message = consult.send(room.id(), ConsultMsgType.SUGGEST, "到院建议", key, 1L);
        assertThat(consult.send(room.id(), ConsultMsgType.SUGGEST, "到院建议", key, 1L).id()).isEqualTo(message.id());
        assertThatThrownBy(() -> consult.send(room.id(), ConsultMsgType.SUGGEST, "另一条", key, 1L))
                .isInstanceOf(BizException.class);
        consult.close(room.id(), "测试小结");
        ClinicContext.clear();
        UserContext.set(clientUser());
        var input = new AppointmentForm(FIRST_PET_ID, IT_DOCTOR_ID, IT_SCHEDULE_ID, "挂号", null,
                null, false, message.id(), true, 1L);
        var order = booking.create(input, "referral-1234");
        asDoctor();
        assertThat(referrals.summary(order.id())).isNull();
        jdbc.update("UPDATE appointment SET status=1, accept_time=NOW() WHERE id=?", order.id());
        assertThat(referrals.summary(order.id())).isNull();
        jdbc.update("UPDATE appointment SET pay_status=1 WHERE id=?", order.id());
        assertThat(referrals.summary(order.id())).isNull();
        jdbc.update("UPDATE appointment SET checked_in_at=NOW() WHERE id=?", order.id());
        assertThat(Objects.requireNonNull(referrals.summary(order.id())).summary()).isEqualTo("测试小结");
        jdbc.update("UPDATE appointment SET accept_time=NOW()-INTERVAL 24 HOUR WHERE id=?", order.id());
        assertThat(referrals.summary(order.id())).isNull();
        jdbc.update("UPDATE appointment SET accept_time=NOW() WHERE id=?", order.id());
        ClinicContext.clear();
        UserContext.set(clientUser());
        referrals.revoke(message.id());
        asDoctor();
        assertThat(referrals.summary(order.id())).isNull();
    }
}
