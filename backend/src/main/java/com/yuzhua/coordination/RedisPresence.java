package com.yuzhua.coordination;

import io.lettuce.core.ScriptOutputType;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/** 连接代次仅可由认证登记替换。心跳及注销须匹配代次，同一工作空间的在线医生按失效秒排序。 */
@Component
@RequiredArgsConstructor
public class RedisPresence {
    private static final String UPDATE = """
            local old = redis.call('get',KEYS[1])
            if ARGV[1] ~= 'OPEN' and not old then return 'expired' end
            if ARGV[1] ~= 'OPEN' and old ~= ARGV[2] then return 'stale' end
            if ARGV[1] == 'CLOSE' then
              redis.call('del',KEYS[1])
              if ARGV[3] ~= '' then redis.call('zrem',KEYS[2],ARGV[3]) end
            else
              redis.call('set',KEYS[1],ARGV[2],'EX',45)
              if ARGV[3] ~= '' then
                local sec = tonumber(redis.call('time')[1])
                redis.call('zadd',KEYS[2],sec + 45,ARGV[3])
                redis.call('expire',KEYS[2],90)
              end
            end
            return old or ''
            """;
    private static final String LIST = """
            redis.call('zremrangebyscore',KEYS[1],'-inf',redis.call('time')[1])
            return redis.call('zrange',KEYS[1],0,-1)
            """;
    private final RedisLink redis;

    public enum Action { OPEN, TOUCH, CLOSE }

    private static String index(long workspace) {
        return "yz:ws:doctors:" + workspace;
    }

    public @Nullable Set<Long> onlineDoctors(long workspace) {
        List<String> ids = redis.execute(cmd ->
                cmd.eval(LIST, ScriptOutputType.MULTI, new String[]{index(workspace)}));
        return ids == null ? null : ids.stream().map(Long::valueOf).collect(Collectors.toUnmodifiableSet());
    }

    public @Nullable String update(long workspace, String key, String generation,
                                   @Nullable Long doctorId, Action action) {
        return redis.execute(cmd -> cmd.eval(UPDATE, ScriptOutputType.VALUE,
                new String[]{"yz:ws:user:" + workspace + ":" + key, index(workspace)},
                action.name(), generation, doctorId == null ? "" : doctorId.toString()));
    }
}
