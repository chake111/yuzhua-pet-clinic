package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.security.ClinicContext;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class ClinicDirectory {
    public record Clinic(long id, String name, String area, String address, BigDecimal latitude,
                         BigDecimal longitude, String phone, int status, List<Long> serviceItemIds) {}
    public record Item(long id, String name) {}
    private final JdbcTemplate db;

    public List<Item> services() {
        return db.query("SELECT id,name FROM service_item WHERE workspace_id=? AND status=1 ORDER BY id",
                (row, i) -> new Item(row.getLong(1), row.getString(2)), ClinicContext.workspaceId());
    }

    public List<Clinic> clinics() {
        long workspace = ClinicContext.workspaceId();
        var links = db.query("SELECT clinic_id,service_item_id FROM clinic_service_item "
                + "WHERE workspace_id=? ORDER BY service_item_id",
                (rs, n) -> new long[]{rs.getLong(1), rs.getLong(2)}, workspace);
        return db.query("SELECT * FROM clinic WHERE workspace_id=? ORDER BY id", (rs, n) -> {
            long id = rs.getLong("id");
            return new Clinic(id, rs.getString("name"), rs.getString("area"), rs.getString("address"),
                    rs.getBigDecimal("latitude"), rs.getBigDecimal("longitude"), rs.getString("phone"),
                    rs.getInt("status"), links.stream().filter(link -> link[0] == id).map(link -> link[1]).toList());
        }, workspace);
    }

    @Transactional
    public void setServices(long id, List<Long> itemIds) {
        Long scope = ClinicContext.clinicId();
        long workspace = ClinicContext.workspaceId();
        if (scope != null && scope != id) {
            throw BizException.forbidden("仅可维护本院项目");
        }
        if (db.queryForList("SELECT id FROM clinic WHERE workspace_id=? AND id=? FOR UPDATE", Long.class,
                workspace, id).isEmpty() || !services().stream().map(Item::id).toList().containsAll(itemIds)) {
            throw new BizException("院区或服务项目已变化");
        }
        var used = db.queryForList("SELECT DISTINCT service_item_id FROM appointment WHERE workspace_id=?"
                + " AND clinic_id=? AND status IN (0,1) AND deleted=0 AND service_item_id IS NOT NULL", Long.class, workspace, id);
        if (!itemIds.containsAll(used)) {
            throw new BizException("仍有预约需要该项目，请先处理受影响的预约");
        }
        db.update("DELETE FROM clinic_service_item WHERE workspace_id=? AND clinic_id=?", workspace, id);
        for (Long itemId : itemIds.stream().distinct().toList()) {
            db.update("INSERT INTO clinic_service_item(workspace_id,clinic_id,service_item_id) VALUES(?,?,?)",
                    workspace, id, Objects.requireNonNull(itemId));
        }
    }
}
