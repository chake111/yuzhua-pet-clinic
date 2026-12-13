package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.dto.FileUploadDto;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import com.yuzhua.security.WorkspaceRegistry;
import com.yuzhua.vo.PresignedUploadVo;
import com.yuzhua.vo.UploadVo;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Objects;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@ConditionalOnProperty(name = "yuzhua.storage.enabled", havingValue = "true")
public class ObjectFileService implements FileBinder {
    private final JdbcTemplate db;
    private final SeaweedStore store;
    private final FileVisibility visibility;

    @Transactional
    public PresignedUploadVo presign(FileUploadDto.Presign req) {
        LoginUser actor = UserContext.require();
        if (!allowed(actor, req.purpose())) throw denied();
        String id = UUID.randomUUID().toString().replace("-", "");
        long workspace = ClinicContext.workspaceId();
        if (workspace != actor.getWorkspaceId()) throw denied();
        WorkspaceRegistry.requireActiveForWrite(db, workspace);
        Long clinic = req.clinicId() == null ? actor.getClinicId() : req.clinicId();
        if (actor.getClinicId() != null && !actor.getClinicId().equals(clinic)) throw denied();
        if (clinic != null && db.queryForList("SELECT id FROM clinic WHERE workspace_id=? AND id=?",
                Long.class, workspace, clinic).isEmpty()) throw denied();
        db.update("""
                INSERT INTO file_object
                 (id,workspace_id,clinic_id,owner_type,owner_id,purpose,size_bytes,content_type,sha256)
                VALUES (?,?,?,?,?,?,?,?,?)
                """, id, workspace, clinic, ownerType(actor), UserContext.requireId(), req.purpose(),
                req.size(), req.contentType(), req.sha256());
        return new PresignedUploadVo(id, store.uploadUrl(temporary(workspace, id)), SeaweedStore.UPLOAD_SECONDS);
    }

    @Transactional
    public UploadVo confirm(FileUploadDto.Confirm req) {
        WorkspaceRegistry.requireActiveForWrite(db, ClinicContext.workspaceId());
        StoredFile file = get(req.id(), true);
        if (!file.ownedBy(UserContext.require()) || file.expired()) throw denied();
        if (!"PENDING".equals(file.state())) {
            if (!req.etag().equals(file.etag())) throw new BizException("图片版本已变化，请重新上传");
            return new UploadVo(file.reference());
        }
        byte[] content = store.read(temporary(file.workspace(), file.id()), req.etag(), file.size());
        if (!SeaweedStore.sha256(content).equals(file.sha())) throw new BizException("图片校验和不匹配");
        FileStorageService.requireImageHeader(content, file.mime().substring("image/".length()));
        // 原因: 将已核验的字节写到独立对象，浏览器重放 PUT 后也无法替换已确认的内容。
        String etag = store.write(protectedKey(file.workspace(), file.id()), file.mime(), content);
        db.update("""
                UPDATE file_object SET source_etag=?,protected_etag=?,state='VERIFIED',verified_at=NOW(3)
                WHERE workspace_id=? AND id=? AND state='PENDING'
                """, req.etag(), etag, file.workspace(), file.id());
        return new UploadVo(file.reference());
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void bind(String ref, String purpose, Long targetId, @Nullable Long clinicId) {
        if (!ref.matches("/api/common/files/[a-f0-9]{32}/access")) throw denied();
        StoredFile file = get(ref.substring(PREFIX.length(), ref.length() - SUFFIX.length()), true);
        if (!file.purpose().equals(purpose)) throw denied();
        if ("BOUND".equals(file.state())) {
            if (!targetId.equals(file.target())) throw denied();
            return;
        }
        if (!"VERIFIED".equals(file.state()) || !file.ownedBy(UserContext.require()) || file.expired()) throw denied();
        Long scope = visibility.targetClinic(file, targetId, clinicId);
        if (file.clinic() != null && !file.clinic().equals(scope)) throw denied();
        int changed = db.update("""
                UPDATE file_object SET state='BOUND',target_id=?,clinic_id=?,bound_at=NOW(3)
                WHERE workspace_id=? AND id=? AND state='VERIFIED'
                """, targetId, scope, file.workspace(), file.id());
        if (changed != 1) throw denied();
    }

    public UploadVo access(String id) {
        StoredFile file = get(id, false);
        boolean visible = switch (file.state()) {
            case "VERIFIED" -> !file.expired() && file.ownedBy(UserContext.get());
            case "BOUND" -> visibility.readable(file, UserContext.get());
            default -> false;
        };
        if (!visible) throw BizException.notFound("图片");
        return new UploadVo(store.accessUrl(protectedKey(file.workspace(), file.id())));
    }

    private StoredFile get(String id, boolean lock) {
        if (!id.matches("[a-f0-9]{32}")) throw BizException.notFound("图片");
        String sql = """
                SELECT *, created_at < NOW(3) - INTERVAL 24 HOUR AS expired
                FROM file_object WHERE workspace_id=? AND id=?
                """;
        return db.query(lock ? sql + " FOR UPDATE" : sql, StoredFile::from, ClinicContext.workspaceId(), id)
                .stream().findFirst().orElseThrow(() -> BizException.notFound("图片"));
    }

    private static boolean allowed(LoginUser user, String purpose) {
        return switch (purpose) {
            case "PROFILE", "BOOKING", "CONSULT", "REVIEW" -> user.isClient();
            case "MESSAGE" -> user.isClient() || user.isDoctor();
            case "PET" -> user.isClient() || user.isAdmin();
            case "DOCTOR", "NOTICE" -> user.isAdmin();
            case "RECORD" -> user.isDoctor() || user.isAdmin();
            default -> false;
        };
    }

    static String temporary(long workspace, String id) {
        return "tmp/" + workspace + "/" + id;
    }

    static String protectedKey(long workspace, String id) {
        return "protected/" + workspace + "/" + id;
    }

    private static BizException denied() {
        return BizException.forbidden("图片所属账号、用途或有效期不符，请重新上传");
    }

    private static String ownerType(LoginUser actor) {
        return actor.isClient() ? "CLIENT" : actor.isDoctor() ? "DOCTOR" : "ADMIN";
    }

    record StoredFile(String id, long workspace, @Nullable Long clinic, String owner, long ownerId, String purpose,
                      @Nullable Long target, String state, int size, String sha, String mime,
                      @Nullable String etag, boolean expired) {
        static StoredFile from(ResultSet row, int index) throws SQLException {
            return new StoredFile(row.getString("id"), row.getLong("workspace_id"), row.getObject("clinic_id", Long.class),
                    row.getString("owner_type"), row.getLong("owner_id"), row.getString("purpose"),
                    row.getObject("target_id", Long.class), row.getString("state"), row.getInt("size_bytes"),
                    row.getString("sha256"), row.getString("content_type"), row.getString("source_etag"),
                    row.getBoolean("expired"));
        }

        String reference() {
            return PREFIX + id + SUFFIX;
        }

        boolean ownedBy(@Nullable LoginUser actor) {
            return actor != null && actor.getWorkspaceId() == workspace && actor.getTyp() != null
                    && ownerType(actor).equals(owner) && Objects.equals(actor.getId(), ownerId);
        }
    }
}
