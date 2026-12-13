package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.coordination.RedisLink;
import com.yuzhua.domain.policy.AppointmentPolicy;
import com.yuzhua.dto.AppointmentForm;
import com.yuzhua.entity.Appointment;
import com.yuzhua.mapper.AppointmentMapper;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.UserContext;
import com.yuzhua.vo.AppointmentVo;
import io.lettuce.core.ScriptOutputType;
import io.lettuce.core.SetArgs;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;

import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.locks.LockSupport;

/** 仅围绕完整的下单事务协调。重放仍走原服务核对宠物、医生和时段。 */
@Service
@RequiredArgsConstructor
public class BookingCoordination {
    private static final ThreadLocal<Boolean> INSERTED = new ThreadLocal<>();
    private static final int LOCK_SECONDS = 12;
    private static final int ATTEMPTS = 15;
    private static final long BACKOFF_NANOS = 20_000_000;
    private static final String RELEASE = """
            if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) end
            return 0
            """;

    private final AppointmentService appointments;
    private final AppointmentMapper mapper;
    private final SlotLedger ledger;
    private final RedisLink redis;

    static boolean createdInRequest() {
        return Boolean.TRUE.equals(INSERTED.get());
    }

    public static void created() {
        if (INSERTED.get() != null) {
            INSERTED.set(true);
        }
    }

    public @Nullable AppointmentVo resolve(String idem) {
        String key = AppointmentPolicy.validateIdempotencyKey(idem);
        if (key == null) {
            throw new BizException("请输入原订单幂等键");
        }
        Appointment a = mapper.selectByUserAndIdemKey(UserContext.requireId(), key);
        return a == null ? null : appointments.detail(Objects.requireNonNull(a.getId()));
    }

    public AppointmentVo create(AppointmentForm form, @Nullable String idem) {
        String key = AppointmentPolicy.validateIdempotencyKey(idem);
        if (key == null || !redis.enabled()) {
            return attempt(form, key);
        }
        Long userId = UserContext.requireId();
        String lock = "yz:booking:" + ClinicContext.workspaceId() + ":" + userId + ":" + key;
        String token = UUID.randomUUID().toString();
        for (int i = 0; i < ATTEMPTS; i++) {
            Boolean owner = redis.execute(cmd -> "OK".equals(cmd.set(lock, token, SetArgs.Builder.nx().ex(LOCK_SECONDS))));
            if (owner == null) {
                break;
            }
            if (owner) {
                try {
                    return mapper.selectByUserAndIdemKey(userId, key) != null
                            ? appointments.create(form, key) : attempt(form, key);
                } finally {
                    redis.execute(cmd -> cmd.eval(RELEASE, ScriptOutputType.INTEGER, new String[]{lock}, token));
                }
            }
            LockSupport.parkNanos(BACKOFF_NANOS);
            if (mapper.selectByUserAndIdemKey(userId, key) != null) {
                return appointments.create(form, key);
            }
        }
        return appointments.create(form, key);
    }

    private AppointmentVo attempt(AppointmentForm form, @Nullable String key) {
        Long schedule = form.scheduleId();
        SlotLedger.Hold hold = ledger.reserve(schedule);
        SlotLedger.Outcome outcome = SlotLedger.Outcome.UNKNOWN;
        INSERTED.set(false);
        try {
            AppointmentVo result = appointments.create(form, key);
            outcome = Boolean.TRUE.equals(INSERTED.get()) ? SlotLedger.Outcome.CREATED : SlotLedger.Outcome.REPLAY;
            return result;
        } catch (BizException refused) {
            outcome = SlotLedger.Outcome.ROLLBACK;
            throw refused;
        } finally {
            INSERTED.remove();
            ledger.finish(hold, outcome, schedule);
        }
    }
}
