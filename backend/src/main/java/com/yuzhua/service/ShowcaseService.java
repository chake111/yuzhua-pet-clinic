package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.security.ClinicContext;
import com.yuzhua.vo.LoginVo;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Objects;

/** 体验身份由固定名单签发。使用独立的空间编号，轮换后旧凭证无法访问新样本。 */
@Service
@RequiredArgsConstructor
public class ShowcaseService {
    public enum Role { USER, DOCTOR, RECEPTION, ADMIN }

    private static final List<String> TABLES = List.of(
            "clinical_access_log", "clinical_access_grant", "consult_referral", "consult_message", "consult_session",
            "appointment_action_log", "doctor_review", "medical_record", "refund_order", "payment_order", "appointment",
            "outbox_event", "mq_consumed_event", "dead_letter_event", "doctor_schedule", "admin_user", "doctor",
            "department", "notice", "pet", "sys_user", "clinic_service_item", "service_item", "clinic");
    private final JdbcTemplate db;
    private final SysUserService owners;
    private final AdminUserService staff;
    private final CheckoutChannel checkout;

    @Value("${YUZHUA_SHOWCASE_ENABLED:false}")
    private boolean enabled;

    @Value("${yuzhua.payment.enabled:false}")
    private boolean paymentsEnabled;

    @Transactional
    public LoginVo login(Role role) {
        if (!enabled || !"MOCK".equals(checkout.forOrder(paymentsEnabled))) {
            throw BizException.forbidden("本环境暂未开放体验");
        }
        // 多实例首次进入时只创建一组样本。1 号空间仅用作锁，始终保留。
        db.queryForObject("SELECT id FROM demo_workspace WHERE id=1 FOR UPDATE", Long.class);
        var current = db.queryForList("SELECT id FROM demo_workspace WHERE id>1 AND state='SHOWCASE' "
                + "AND expires_at>NOW() FOR UPDATE", Long.class);
        long id;
        if (current.isEmpty()) {
            id = insert("INSERT INTO demo_workspace(state,expires_at) VALUES('SHOWCASE',CURDATE()+INTERVAL 1 DAY)");
            seed(id);
        } else {
            id = Objects.requireNonNull(current.getFirst());
        }
        ClinicContext.set(id, null);
        try {
            return switch (role) {
                case USER -> owners.showcase("owner");
                case DOCTOR -> staff.showcase("doctor");
                case RECEPTION -> staff.showcase("reception");
                case ADMIN -> staff.showcase("hq");
            };
        } finally {
            ClinicContext.clear();
        }
    }

    @Transactional
    public void purgeExpired() {
        if (!enabled) return;
        // 留出在途请求的结束时间。仅清理本功能创建且已过期的模拟账目。
        var expired = db.queryForList("""
                SELECT id FROM demo_workspace w WHERE id>1 AND state='SHOWCASE'
                AND expires_at < NOW()-INTERVAL 5 MINUTE
                AND NOT EXISTS (SELECT 1 FROM payment_order p WHERE p.workspace_id=w.id AND p.channel<>'MOCK')
                FOR UPDATE
                """, Long.class);
        for (Long id : expired) {
            for (String table : TABLES) {
                db.update("DELETE FROM " + table + " WHERE workspace_id=?", id);
            }
            db.update("DELETE FROM demo_workspace WHERE id=? AND state='SHOWCASE'", id);
        }
    }

    private long insert(String sql, Object... values) {
        db.update(sql, values);
        return Objects.requireNonNull(db.queryForObject("SELECT LAST_INSERT_ID()", Long.class));
    }

    private void seed(long workspace) {
        long user = insert("INSERT INTO sys_user(workspace_id,username,password,nickname) VALUES(?,'owner','!','林小满')", workspace);
        db.update("""
                INSERT INTO pet(workspace_id,user_id,name,species,breed,gender,age_month,weight,avatar)
                VALUES(?,?,'奶糖','猫','中华田园猫',2,28,3.6,'/api/uploads/seed/pet-02.jpg'),
                      (?,?,'豆包','狗','柯基',1,50,12.4,'/api/uploads/seed/pet-03.jpg'),
                      (?,?,'布丁','猫','英国短毛猫',1,36,5.8,'/api/uploads/seed/pet-01.jpg'),
                      (?,?,'团子','狗','萨摩耶',2,39,21,'/api/uploads/seed/pet-04.jpg'),
                      (?,?,'阿黄','狗','金毛寻回犬',1,72,31.5,'/api/uploads/seed/pet-05.jpg')
                """, workspace, user, workspace, user, workspace, user, workspace, user, workspace, user);
        db.update("INSERT INTO admin_user(workspace_id,username,password,real_name,role) "
                + "VALUES(?,'hq','!','总部管理员','ADMIN')", workspace);
        db.update("INSERT INTO notice(workspace_id,clinic_id,title,content,status,publish_time) "
                + "VALUES(?,1,'演示就诊指南','院区与地址均为虚构，请使用虚构资料体验。',1,NOW())", workspace);
        long dept = insert("INSERT INTO department(workspace_id,name,code) VALUES(?,'综合门诊','GENERAL')", workspace);
        for (String service : List.of("基础门诊", "影像检查", "检验", "疫苗")) {
            insert("INSERT INTO service_item(workspace_id,name) VALUES(?,?)", workspace, service);
        }
        long main = branch(workspace, dept);
        db.update("UPDATE notice SET clinic_id=? WHERE workspace_id=?", main, workspace);
        readyVisit(workspace, user);
    }

    private long branch(long workspace, long dept) {
        long clinic = insert("""
                INSERT INTO clinic(workspace_id,name,area,address,latitude,longitude,phone)
                VALUES(?,'城东分院','城东区','康宁路 18 号',31.238,121.636,'演示专用')
                """, workspace);
        db.update("INSERT INTO clinic_service_item SELECT ?,?,id FROM service_item WHERE workspace_id=?",
                workspace, clinic, workspace);
        long doctor = insert("""
                INSERT INTO doctor(workspace_id,clinic_id,name,department_id,title,specialty,consultation_fee,work_years,avatar,introduction)
                VALUES(?,?,'赵启铭',?,'主治医师','猫犬常见病与日常健康管理',50,12,'/api/uploads/seed/doctor-03.jpg',
                    '负责城东分院综合门诊，日常接诊猫犬消化、皮肤问题，提供疫苗接种和体检服务。')
                """, workspace, clinic, dept);
        db.update("""
                INSERT INTO admin_user(workspace_id,clinic_id,username,password,real_name,role,doctor_id)
                VALUES(?,?,'doctor','!','赵启铭','DOCTOR',?),(?,?,'reception','!','城东前台','ADMIN',NULL)
                """, workspace, clinic, doctor, workspace, clinic);
        db.update("""
                INSERT INTO doctor_schedule(workspace_id,clinic_id,doctor_id,work_date,period,start_time,end_time,
                    booking_cutoff,checkin_open_at,checkin_deadline)
                SELECT ?,?,?,d,period,starts,ends,TIMESTAMP(d,ends)-INTERVAL 60 MINUTE,
                    TIMESTAMP(d,starts)-INTERVAL 60 MINUTE,TIMESTAMP(d,ends)-INTERVAL 20 MINUTE
                FROM (SELECT CURDATE()+INTERVAL n DAY d FROM (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2
                    UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6) days_ahead) dates
                CROSS JOIN (SELECT 1 period,'00:00' starts,'12:00' ends UNION ALL SELECT 2,'12:00','18:00'
                    UNION ALL SELECT 3,'18:00','23:59') slots
                """, workspace, clinic, doctor);
        return clinic;
    }

    private void readyVisit(long workspace, long owner) {
        db.update("""
                INSERT INTO appointment(workspace_id,clinic_id,order_no,user_id,pet_id,doctor_id,department_id,
                    schedule_id,consult_type,appointment_date,period,start_time,end_time,queue_no,symptom,amount,
                    pay_status,pay_type,pay_time,payment_state,checked_in_at,checkin_open_at,checkin_deadline,
                    pet_name_snapshot,address_snapshot)
                SELECT s.workspace_id,s.clinic_id,CONCAT('YZ',DATE_FORMAT(s.work_date,'%Y%m%d'),LPAD(s.id,10,'0')),?,p.id,d.id,d.department_id,
                    s.id,2,s.work_date,s.period,s.start_time,s.end_time,1,'近两天食欲下降，想检查一下',50,
                    1,'MOCK',NOW(),'LEGACY_MOCK',NOW(),s.checkin_open_at,s.checkin_deadline,p.name,c.address
                FROM doctor_schedule s JOIN doctor d ON d.id=s.doctor_id JOIN clinic c ON c.id=s.clinic_id
                JOIN pet p ON p.user_id=? AND p.name='豆包' AND p.workspace_id=s.workspace_id
                WHERE s.workspace_id=? AND s.work_date=CURDATE() AND s.start_time<=CURTIME()
                ORDER BY s.start_time DESC LIMIT 1
                """, owner, owner, workspace);
        db.update("""
                UPDATE doctor_schedule s JOIN appointment a ON a.schedule_id=s.id AND s.workspace_id=a.workspace_id
                SET s.last_queue_no=1,s.remain_num=s.total_num-1 WHERE s.workspace_id=?
                """, workspace);
    }
}
