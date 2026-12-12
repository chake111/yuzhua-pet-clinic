package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.security.WorkspaceRegistry;
import com.yuzhua.vo.LoginVo;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class DemoWorkspaceService {
    public enum Role { OWNER, DOCTOR, CLINIC_ADMIN, HQ_ADMIN }

    private final JdbcTemplate db;
    private final SysUserService owners;
    private final AdminUserService staff;
    private final WorkspaceRegistry spaces;

    @Value("${yuzhua.demo.capacity:10}")
    private int capacity;

    @Transactional
    public long create(String secret, boolean reset) {
        if (!spaces.enabled()) {
            throw BizException.forbidden("当前环境未启用演示");
        }
        // Serialize admission across nodes. Row 1 is reserved and never leased to visitors.
        db.queryForObject("SELECT id FROM demo_workspace WHERE id=1 FOR UPDATE", Long.class);
        if (reset) {
            expire(ClinicContext.workspaceId());
        }
        Long active = db.queryForObject("SELECT COUNT(*) FROM demo_workspace WHERE " + WorkspaceRegistry.ACTIVE, Long.class);
        if (active == null || active >= capacity) {
            throw new BizException(org.springframework.http.HttpStatus.TOO_MANY_REQUESTS.value(), "体验人数已达上限，请稍后重试");
        }
        long id = insert("INSERT INTO demo_workspace(key_hash,state,expires_at) "
                + "VALUES(UNHEX(SHA2(?,256)),'ACTIVE',NOW()+INTERVAL 24 HOUR)", secret);
        seed(id);
        return id;
    }

    private long insert(String sql, Object... values) {
        db.update(sql, values);
        return Objects.requireNonNull(db.queryForObject("SELECT LAST_INSERT_ID()", Long.class));
    }

    private void seed(long workspace) {
        long user = insert("INSERT INTO sys_user(workspace_id,username,password,nickname) VALUES(?,'owner','!','林小满')", workspace);
        db.update("INSERT INTO pet(workspace_id,user_id,name,species) VALUES(?,?,'奶糖','猫'),(?,?,'豆包','狗')",
                workspace, user, workspace, user);
        db.update("INSERT INTO admin_user(workspace_id,username,password,real_name,role) "
                + "VALUES(?,'hq','!','总部管理员','ADMIN')", workspace);
        db.update("INSERT INTO notice(workspace_id,clinic_id,title,content,status,publish_time) "
                + "VALUES(?,1,'演示就诊指南','院区与地址均为虚构，请使用虚构资料体验。',1,NOW())", workspace);
        long dept = insert("INSERT INTO department(workspace_id,name,code) VALUES(?,'综合门诊','GENERAL')", workspace);
        for (String service : List.of("基础门诊", "影像检查", "检验", "疫苗")) {
            insert("INSERT INTO service_item(workspace_id,name) VALUES(?,?)", workspace, service);
        }
        long main = branch(workspace, dept, new Branch("旗舰总院", "中心区", "陈明远", "31.2304", "121.4737", "全部"));
        db.update("UPDATE notice SET clinic_id=? WHERE workspace_id=?", main, workspace);
        branch(workspace, dept, new Branch("城东分院", "城东区", "徐晓芸", "31.238", "121.636", "影像检查"));
        branch(workspace, dept, new Branch("城南分院", "城南区", "杨辰", "31.076", "121.45", "疫苗"));
    }

    private record Branch(String name, String area, String doctor, String lat, String lon, String extra) {}

    private long branch(long workspace, long dept, Branch branch) {
        String name = branch.name();
        String area = branch.area();
        String doctor = branch.doctor();
        String lat = branch.lat();
        String lon = branch.lon();
        String extra = branch.extra();
        long clinic = insert("INSERT INTO clinic(workspace_id,name,area,address,latitude,longitude,phone) "
                + "VALUES(?,?,?,CONCAT('示例地址 · ',?,'康宁路 1 号'),?,?,'演示专用')", workspace, name, area, area, lat, lon);
        db.update("INSERT INTO clinic_service_item SELECT ?,?,id FROM service_item WHERE workspace_id=? "
                + "AND (?='全部' OR name IN ('基础门诊','检验',?))", workspace, clinic, workspace, extra, extra);
        long doctorId = insert("INSERT INTO doctor(workspace_id,clinic_id,name,department_id,title,specialty,consultation_fee) "
                + "VALUES(?,?,?,?,'主治医师','猫犬常见病与日常健康管理',50)", workspace, clinic, doctor, dept);
        String key = "全部".equals(extra) ? "" : "-" + clinic;
        db.update("INSERT INTO admin_user(workspace_id,clinic_id,username,password,real_name,role,doctor_id) "
                + "VALUES(?,?,?,'!',?,'DOCTOR',?),(?,?,?,'!',?,'ADMIN',NULL)",
                workspace, clinic, "doctor" + key, doctor, doctorId, workspace, clinic, "reception" + key, name + "前台");
        db.update("""
                INSERT INTO doctor_schedule(workspace_id,clinic_id,doctor_id,work_date,period,start_time,end_time)
                SELECT ?,?,?,DATE_ADD(CURDATE(),INTERVAL n DAY),period,starts,ends
                FROM (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
                      UNION ALL SELECT 5 UNION ALL SELECT 6) days_ahead
                CROSS JOIN (SELECT 1 period,'08:00' starts,'12:00' ends UNION ALL SELECT 2,'13:00','18:00'
                      UNION ALL SELECT 3,'18:00','23:59') slots
                """, workspace, clinic, doctorId);
        return clinic;
    }

    public LoginVo session(Role role, @org.jspecify.annotations.Nullable Long clinicId) {
        String key = "";
        if (clinicId != null) {
            var ids = db.queryForList("SELECT id FROM clinic WHERE workspace_id=? ORDER BY id",
                    Long.class, ClinicContext.workspaceId());
            if (!ids.contains(clinicId)) {
                throw BizException.notFound("体验院区");
            }
            key = clinicId.equals(ids.getFirst()) ? "" : "-" + clinicId;
        }
        return switch (role) {
            case OWNER -> owners.demoSession("owner");
            case DOCTOR -> staff.demoSession("doctor" + key);
            case CLINIC_ADMIN -> staff.demoSession("reception" + key);
            case HQ_ADMIN -> staff.demoSession("hq");
        };
    }

    @Transactional
    public void expire(long workspace) {
        if (workspace <= 1 || db.update("UPDATE demo_workspace SET state='CLOSING',key_hash=NULL "
                + "WHERE id=? AND state='ACTIVE'", workspace) == 0) {
            throw new BizException(401, "体验空间已关闭");
        }
        db.update("UPDATE consult_session SET status=2,end_time=NOW() WHERE workspace_id=? AND status IN (0,1)", workspace);
        db.update("UPDATE clinical_access_grant SET revoked_at=NOW() WHERE workspace_id=? AND revoked_at IS NULL", workspace);
    }
}
