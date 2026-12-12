package com.yuzhua.service;

import com.yuzhua.it.MySqlITSupport;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class LegacyFileMigrationIT extends MySqlITSupport {
    @TempDir private Path volume;
    @Autowired private TransactionTemplate tx;

    @Test
    void delayedCleanupWaitsForDirectUploadReplayWindow() {
        var store = mock(SeaweedStore.class);
        var cleaner = new FileCleanup(jdbc, store, tx);
        jdbc.update("""
                INSERT INTO file_object(id, workspace_id, owner_type, owner_id, purpose, size_bytes, content_type, sha256)
                VALUES(REPEAT('a',32),702,'CLIENT',42,'PET',20,'image/png',REPEAT('b',64))
                """);
        tx.executeWithoutResult(status -> cleaner.discardWorkspace(702));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM file_object WHERE workspace_id=702",
                Integer.class)).isEqualTo(1);
        jdbc.update("UPDATE file_object SET created_at=NOW()-INTERVAL 11 MINUTE WHERE workspace_id=702");
        tx.executeWithoutResult(status -> cleaner.discardWorkspace(702));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM file_object WHERE workspace_id=702",
                Integer.class)).isZero();
    }

    @Test
    void replacesOnlyNonSeedPathsAndRechecksEveryCopiedByteBeforeCommit() throws Exception {
        jdbc.update("DELETE FROM file_object");
        byte[] source = "GIF89a123".getBytes(StandardCharsets.US_ASCII);
        Files.write(volume.resolve("demo.gif"), source);
        String url = "/api/uploads/demo.gif";
        jdbc.update("UPDATE pet SET avatar=? WHERE id=?", url, FIRST_PET_ID);
        jdbc.update("UPDATE doctor SET avatar='/api/uploads/seed/doc.jpg' WHERE id=?", IT_DOCTOR_ID);
        var store = mock(SeaweedStore.class);
        when(store.write(anyString(), eq("image/gif"), eq(source))).thenReturn("version");
        when(store.read(anyString(), eq("version"), eq(source.length))).thenReturn(new byte[source.length], source);
        var migration = new LegacyFileMigration(jdbc, store, volume.toRealPath());
        assertThatThrownBy(() -> tx.executeWithoutResult(status -> {
            migration.migrate();
            migration.verify();
        })).isInstanceOf(IllegalStateException.class).hasMessageContaining("内容不一致");
        assertThat(jdbc.queryForObject("SELECT avatar FROM pet WHERE id=?", String.class, FIRST_PET_ID)).isEqualTo(url);
        tx.executeWithoutResult(status -> {
            migration.migrate();
            migration.verify();
        });
        assertThat(jdbc.queryForObject("SELECT avatar FROM pet WHERE id=?", String.class, FIRST_PET_ID))
                .matches("/api/common/files/[a-f0-9]{32}/access");
        assertThat(jdbc.queryForObject("SELECT avatar FROM doctor WHERE id=?", String.class, IT_DOCTOR_ID))
                .isEqualTo("/api/uploads/seed/doc.jpg");
        migration.migrate();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM file_object", Integer.class)).isEqualTo(1);
    }
}
