package com.yuzhua.service;

import com.yuzhua.consult.ws.SlotChanged;
import com.yuzhua.coordination.RedisLink;
import com.yuzhua.entity.DoctorSchedule;
import com.yuzhua.mapper.DoctorScheduleMapper;
import com.yuzhua.security.ClinicContext;
import io.lettuce.core.ScriptOutputType;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.UUID;

/** 每次重建都先占用一个新版本，再读数据库。过期补偿和迟到初始化只能写原版本。 */
@Component
@RequiredArgsConstructor
public class SlotLedger {
    static final String RESERVE = """
            local rev = redis.call('hget',KEYS[1],'rev')
            if not rev then
              redis.call('hset',KEYS[1],'rev',ARGV[1])
              redis.call('expire',KEYS[1],3)
              return 'init'
            end
            if not redis.call('hget',KEYS[1],'left') then
              if rev ~= ARGV[1] or not ARGV[3] then return 'busy' end
              redis.call('hset',KEYS[1],'left',ARGV[3])
              redis.call('expire',KEYS[1],30)
            end
            if redis.call('hexists',KEYS[1],ARGV[2]) == 1 then return rev end
            if tonumber(redis.call('hget',KEYS[1],'left')) <= 0 then return 'empty' end
            redis.call('hincrby',KEYS[1],'left',-1)
            redis.call('hset',KEYS[1],ARGV[2],1)
            return rev
            """;
    static final String FINISH = """
            if redis.call('hget',KEYS[1],'rev') ~= ARGV[1] then return 0 end
            if redis.call('hdel',KEYS[1],ARGV[2]) == 0 then return 0 end
            if ARGV[3] == 'UNKNOWN' then return redis.call('del',KEYS[1]) end
            if ARGV[3] ~= 'CREATED' then redis.call('hincrby',KEYS[1],'left',1) end
            return 1
            """;
    private final RedisLink redis;
    private final DoctorScheduleMapper schedules;
    @Value("${YUZHUA_BOOKING_PREDEDUCT:false}")
    private boolean enabled;

    record Hold(String key, String revision, String token) {}
    enum Outcome { CREATED, REPLAY, ROLLBACK, UNKNOWN }

    private static String key(Long schedule) {
        return "yz:stock:" + ClinicContext.workspaceId() + ":" + schedule;
    }

    @TransactionalEventListener(fallbackExecution = true)
    public void invalidate(SlotChanged event) {
        if (enabled && !BookingCoordination.createdInRequest()) {
            redis.execute(cmd -> cmd.del(key(event.scheduleId())));
        }
    }

    @Nullable Hold reserve(Long schedule) {
        if (!enabled || !redis.enabled()) {
            return null;
        }
        String key = key(schedule);
        String rev = UUID.randomUUID().toString();
        String token = UUID.randomUUID().toString();
        String result = redis.execute(cmd -> cmd.eval(RESERVE, ScriptOutputType.VALUE, new String[]{key}, rev, token));
        if ("init".equals(result)) {
            DoctorSchedule row = schedules.selectById(schedule);
            if (row == null || row.getRemainNum() == null) {
                return null;
            }
            result = redis.execute(cmd -> cmd.eval(RESERVE, ScriptOutputType.VALUE,
                    new String[]{key}, rev, token, String.valueOf(row.getRemainNum())));
        }
        if (result == null || "busy".equals(result) || "init".equals(result) || "empty".equals(result)) {
            return null;
        }
        return new Hold(key, result, token);
    }

    void finish(@Nullable Hold hold, Outcome outcome, Long schedule) {
        if (hold == null) {
            if (outcome == Outcome.CREATED || outcome == Outcome.UNKNOWN) {
                invalidate(new SlotChanged(schedule));
            }
            return;
        }
        redis.execute(cmd -> cmd.eval(FINISH, ScriptOutputType.INTEGER, new String[]{hold.key()},
                hold.revision(), hold.token(), outcome.name()));
    }
}
