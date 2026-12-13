package com.yuzhua.service;

import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
@RequiredArgsConstructor
@ConditionalOnProperty(name = "yuzhua.storage.enabled", havingValue = "true")
public class FileCleanup {
    private final JdbcTemplate db;
    private final SeaweedStore store;
    private final TransactionTemplate transactions;

    void discardWorkspace(long workspace) {
        if (workspace <= 1) {
            throw new IllegalArgumentException("仅允许清理演示空间");
        }
        // 原因: 重置时原 PUT 签名可能仍有效。保留清理记录至到期并留出传输窗口，避免重放后形成孤儿。
        var ids = db.queryForList("""
                SELECT id FROM file_object WHERE workspace_id=? AND created_at < NOW(3) - INTERVAL 10 MINUTE
                ORDER BY created_at LIMIT 100 FOR UPDATE
                """, String.class, workspace);
        for (String id : ids) {
            if (id != null) {
                store.delete(ObjectFileService.temporary(workspace, id));
                store.delete(ObjectFileService.protectedKey(workspace, id));
                db.update("DELETE FROM file_object WHERE workspace_id=? AND id=?", workspace, id);
            }
        }
    }

    public void sweep() {
        var ids = db.queryForList("""
                SELECT id FROM file_object WHERE
                (state <> 'BOUND' AND created_at < NOW(3) - INTERVAL 24 HOUR)
                OR (temporary_deleted_at IS NULL AND state <> 'PENDING'
                AND created_at < NOW(3) - INTERVAL 10 MINUTE)
                ORDER BY created_at LIMIT 100
                """, String.class);
        for (String id : ids) {
            if (id != null) transactions.executeWithoutResult(tx -> removeIfExpired(id));
        }
    }

    private void removeIfExpired(String id) {
        var rows = db.query("""
                SELECT workspace_id, state <> 'BOUND' AND created_at < NOW(3) - INTERVAL 24 HOUR AS expired
                FROM file_object WHERE id=? FOR UPDATE SKIP LOCKED
                """, (rs, index) -> new Candidate(rs.getLong("workspace_id"), rs.getBoolean("expired")), id);
        if (rows.isEmpty()) return;
        Candidate candidate = rows.getFirst();
        store.delete(ObjectFileService.temporary(candidate.workspace(), id));
        if (candidate.expired()) {
            store.delete(ObjectFileService.protectedKey(candidate.workspace(), id));
            db.update("DELETE FROM file_object WHERE id=? AND state <> 'BOUND'", id);
        } else {
            db.update("UPDATE file_object SET temporary_deleted_at=NOW(3) WHERE id=?", id);
        }
    }

    private record Candidate(long workspace, boolean expired) {}
}
