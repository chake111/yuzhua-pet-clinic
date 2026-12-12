package com.yuzhua.service;

import com.yuzhua.dto.FileUploadDto;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.HashSet;
import java.util.Locale;
import java.util.Objects;

/** 封写后由部署脚本单次调用，复用运行镜像内的签名器和 JDBC 驱动。 */
@Slf4j
public final class LegacyFileMigration {
    private static final String PREFIX = "/api/uploads/";
    private static final int ID_LENGTH = 32;
    private static final List<Source> SOURCES = List.of(
            new Source("sys_user", "avatar", "PROFILE", "id", "NULL"),
            new Source("pet", "avatar", "PET", "user_id", "NULL"),
            new Source("doctor", "avatar", "DOCTOR", "0", "clinic_id"),
            new Source("notice", "cover", "NOTICE", "0", "clinic_id"),
            new Source("appointment", "images", "BOOKING", "user_id", "clinic_id"),
            new Source("consult_session", "images", "CONSULT", "user_id", "clinic_id"),
            new Source("medical_record", "images", "RECORD", "0", "clinic_id"),
            new Source("doctor_review", "images", "REVIEW", "user_id", "clinic_id"),
            new Source("consult_message", "content", "MESSAGE", "0", "clinic_id"));
    private final JdbcTemplate db;
    private final SeaweedStore store;
    private final Path root;

    LegacyFileMigration(JdbcTemplate db, SeaweedStore store, Path root) {
        this.db = db;
        this.store = store;
        this.root = root;
    }

    public static void main(String[] args) throws IOException {
        if (args.length != 1 || !(args[0].equals("verify") || args[0].equals("migrate"))) {
            throw new IllegalArgumentException("指定 migrate 或 verify");
        }
        var source = new DriverManagerDataSource(env("SPRING_DATASOURCE_URL"), env("DB_USERNAME"), env("DB_PASSWORD"));
        URI endpoint = URI.create(env("YUZHUA_STORAGE_ENDPOINT"));
        var storage = new SeaweedStore(endpoint, endpoint, env("YUZHUA_STORAGE_ACCESS_KEY"), env("YUZHUA_STORAGE_SECRET_KEY"));
        var migration = new LegacyFileMigration(new JdbcTemplate(source), storage, Path.of(env("YUZHUA_UPLOAD_DIR")).toRealPath());
        new TransactionTemplate(new DataSourceTransactionManager(source)).executeWithoutResult(tx -> {
            if (args[0].equals("migrate")) migration.migrate();
            migration.verify();
        });
        log.info("历史图片校验事务已提交");
    }

    private static String env(String name) {
        return Objects.requireNonNull(System.getenv(name), name);
    }

    void migrate() {
        var copied = new HashSet<String>();
        long before = boundCount();
        int changed = 0;
        for (Source source : SOURCES) {
            for (Row row : rows(source)) {
                String[] urls = row.urls().split(",", -1);
                for (int i = 0; i < urls.length; i++) {
                    if (legacy(urls[i])) {
                        urls[i] = copy(source, row, urls[i]);
                        copied.add(urls[i]);
                        changed++;
                    }
                }
                String updated = String.join(",", urls);
                if (row.urls().equals(updated)) continue;
                String sql = "UPDATE " + source.table() + " SET " + source.column()
                        + "=? WHERE workspace_id=? AND id=? AND " + source.column() + "=?";
                if (db.update(sql, updated, row.workspace(), row.id(), row.urls()) != 1) {
                    throw new IllegalStateException("迁移期间业务数据发生变化");
                }
            }
        }
        if (boundCount() != before + copied.size()) throw new IllegalStateException("迁移文件数量不一致");
        log.info("已替换历史图片引用数 {}，新建文件数 {}", changed, copied.size());
    }

    private long boundCount() {
        return Objects.requireNonNull(db.queryForObject("SELECT COUNT(*) FROM file_object WHERE state='BOUND'", Long.class));
    }

    private List<Row> rows(Source source) {
        String sql = "SELECT workspace_id,id," + source.owner() + " AS uid," + source.clinic()
                + " AS scope," + source.column() + " AS urls FROM " + source.table()
                + " WHERE " + source.column() + " LIKE '%/api/uploads/%'"
                + ("MESSAGE".equals(source.purpose()) ? " AND msg_type='IMAGE'" : "");
        return db.query(sql, (rs, index) -> new Row(rs.getLong("workspace_id"), rs.getLong("id"),
                rs.getLong("uid"), rs.getObject("scope", Long.class), rs.getString("urls")));
    }

    private static boolean legacy(String url) {
        return url.startsWith(PREFIX) && !url.startsWith(PREFIX + "seed/");
    }

    private String copy(Source source, Row row, String url) {
        byte[] bytes = read(url);
        String ext = url.substring(url.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        FileStorageService.requireImageHeader(bytes, ext);
        String sha = SeaweedStore.sha256(bytes);
        String seed = row.workspace() + "/" + source.purpose() + "/" + row.id() + "/" + url + "/" + sha;
        String id = SeaweedStore.sha256(seed.getBytes(StandardCharsets.UTF_8)).substring(0, ID_LENGTH);
        String mime = "image/" + (ext.equals("jpg") ? "jpeg" : ext);
        String key = ObjectFileService.protectedKey(row.workspace(), id);
        String version = store.write(key, mime, bytes);
        db.update("""
                INSERT INTO file_object(id,workspace_id,clinic_id,owner_type,owner_id,purpose,target_id,size_bytes,
                  content_type,sha256,protected_etag,state,verified_at,bound_at,temporary_deleted_at)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,'BOUND',NOW(3),NOW(3),NOW(3))
                ON DUPLICATE KEY UPDATE protected_etag=?
                """, id, row.workspace(), row.clinic(), row.owner() == 0 ? "SYSTEM" : "CLIENT", row.owner(),
                source.purpose(), row.id(), bytes.length, mime, sha, version, version);
        return FileBinder.PREFIX + id + FileBinder.SUFFIX;
    }

    private byte[] read(String url) {
        try {
            Path local = root.resolve(url.substring(PREFIX.length())).toRealPath();
            if (!local.startsWith(root) || !Files.isRegularFile(local) || Files.size(local) > FileUploadDto.MAX_BYTES) {
                throw new IllegalArgumentException("历史文件路径或大小异常");
            }
            return Files.readAllBytes(local);
        } catch (IOException e) {
            throw new UncheckedIOException("读取历史图片失败", e);
        }
    }

    void verify() {
        long old = SOURCES.stream().flatMap(source -> rows(source).stream())
                .flatMap(row -> java.util.Arrays.stream(row.urls().split(",", -1)))
                .filter(LegacyFileMigration::legacy).count();
        if (old != 0) throw new IllegalStateException("仍有历史图片待迁移");
        var objects = db.query("""
                SELECT workspace_id,id,protected_etag,size_bytes,sha256 FROM file_object WHERE state='BOUND'
                """, (rs, index) -> new Bound(rs.getLong("workspace_id"), rs.getString("id"), rs.getString("protected_etag"),
                rs.getInt("size_bytes"), rs.getString("sha256")));
        long verified = 0;
        for (Bound object : objects) {
            String key = ObjectFileService.protectedKey(object.workspace(), object.id());
            byte[] bytes = store.read(key, object.version(), object.size());
            if (!SeaweedStore.sha256(bytes).equals(object.sha())) throw new IllegalStateException("历史图片内容不一致");
            verified++;
        }
        if (verified != boundCount()) throw new IllegalStateException("历史图片数量不一致");
        log.info("已核对文件数量 {}、大小、版本与 SHA-256 校验和", verified);
    }

    private record Source(String table, String column, String purpose, String owner, String clinic) {}
    private record Row(long workspace, long id, long owner, @Nullable Long clinic, String urls) {}
    private record Bound(long workspace, String id, String version, int size, String sha) {}
}
