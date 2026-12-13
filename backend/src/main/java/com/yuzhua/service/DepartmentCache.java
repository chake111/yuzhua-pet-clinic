package com.yuzhua.service;

import com.yuzhua.coordination.RedisLink;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.vo.DepartmentVo;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.function.Supplier;

/** 只缓存对外的科室目录。下单、授权和号源始终使用业务查询。 */
@Slf4j
@Component
@RequiredArgsConstructor
class DepartmentCache {
    private static final int TTL = 30;
    private final RedisLink redis;
    private final ObjectMapper json;

    private static String key() {
        return "yz:query:department:" + ClinicContext.workspaceId();
    }

    List<DepartmentVo> enabled(Supplier<List<DepartmentVo>> query) {
        String key = key();
        String cached = redis.execute(cmd -> cmd.get(key));
        if (cached != null) {
            try {
                return json.readValue(cached, new TypeReference<List<DepartmentVo>>() {});
            } catch (JacksonException e) {
                log.warn("科室缓存格式变化，重新查询");
            }
        }
        List<DepartmentVo> result = query.get();
        redis.execute(cmd -> cmd.setex(key, TTL, json.writeValueAsString(result)));
        return result;
    }

    void evict() {
        String key = key();
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    redis.execute(cmd -> cmd.del(key));
                }
            });
        } else {
            redis.execute(cmd -> cmd.del(key));
        }
    }
}
