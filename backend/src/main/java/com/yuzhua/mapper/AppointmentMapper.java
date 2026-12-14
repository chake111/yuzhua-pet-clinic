package com.yuzhua.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.yuzhua.entity.Appointment;
import com.yuzhua.vo.DailyTrendItemVo;
import com.yuzhua.vo.NamedCountVo;
import com.yuzhua.vo.StatusCountVo;
import lombok.Data;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Select;
import org.jspecify.annotations.Nullable;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

public interface AppointmentMapper extends BaseMapper<Appointment> {

    String UNAVAILABLE = """
                NOT EXISTS(
                  SELECT 1 FROM doctor_schedule s
                  JOIN doctor d ON s.workspace_id=d.workspace_id AND s.clinic_id=d.clinic_id AND d.id=s.doctor_id
                  JOIN clinic c ON s.workspace_id=c.workspace_id AND s.clinic_id=c.id
                  WHERE s.workspace_id=a.workspace_id AND s.id=a.schedule_id AND s.doctor_id=a.doctor_id AND s.clinic_id=a.clinic_id
                    AND (s.workspace_id=1 OR EXISTS (SELECT 1 FROM demo_workspace w
                        WHERE w.id=s.workspace_id AND w.state='SHOWCASE' AND w.expires_at>NOW()))
                    AND s.clinic_cancelled_at IS NULL AND d.status=1 AND d.deleted=0 AND c.status=1
                    AND (
                """ + AdminUserMapper.DOCTOR_ACCOUNT + """
                    )
                    AND (a.service_item_id IS NULL OR EXISTS(
                       SELECT 1 FROM clinic_service_item cs
                       JOIN service_item i ON i.workspace_id=cs.workspace_id AND i.id=cs.service_item_id
                       WHERE cs.workspace_id=s.workspace_id AND cs.clinic_id=s.clinic_id AND cs.service_item_id=a.service_item_id AND i.status=1
                    ))
                )
                """;

    @org.apache.ibatis.annotations.Insert("""
            INSERT INTO appointment_action_log(workspace_id,clinic_id,appointment_id,action_name,reason)
            SELECT a.workspace_id,a.clinic_id,a.id,'CLINIC_MANUAL','医生停诊'
            FROM appointment a JOIN doctor_schedule s ON s.id=a.schedule_id AND s.workspace_id=a.workspace_id
            WHERE a.workspace_id=#{workspace} AND a.doctor_id=#{doctorId} AND a.deleted=0
              AND a.status IN (0,1) AND (a.status=1 OR a.checked_in_at IS NOT NULL)
              AND s.clinic_cancelled_at IS NULL
            """)
    void markDoctorHandover(@Param("workspace") long workspace, @Param("doctorId") long doctorId);

    record VisitSite(Long appointmentId, @Nullable String name, @Nullable String address, @Nullable String phone,
                     @Nullable String serviceName, boolean handoverPending) {}

    @Select("""
            <script>
            SELECT a.id AS appointmentId,c.name,c.address,c.phone,i.name AS serviceName,
                   (a.status IN (0,1) AND (a.status=1 OR a.checked_in_at IS NOT NULL) AND
            """ + UNAVAILABLE + """
                   ) AS handoverPending
            FROM appointment a JOIN clinic c ON c.id=a.clinic_id AND c.workspace_id=a.workspace_id
            LEFT JOIN service_item i ON i.id=a.service_item_id AND i.workspace_id=a.workspace_id
            WHERE a.id IN
            <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
            </script>
            """)
    List<VisitSite> visitSites(@Param("ids") Collection<Long> ids);

    /** 锁定单张预约行供状态更新前重判归属与当前状态，避免快照读并发退号。 */
    @Select("SELECT * FROM appointment WHERE id = #{id} AND deleted = 0 FOR UPDATE")
    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    @Nullable Appointment selectByIdForUpdate(@Param("id") Long id);

    /** 按 {@code (userId, idemKey)} 查询未软删预约供幂等重放判定：自定义 {@code @Select} 不自动注入逻辑删除过滤，须显式加 {@code deleted = 0}，避免已软删历史单阻断同键重试。 */
    @Select("SELECT * FROM appointment WHERE user_id = #{userId} AND idem_key = #{idemKey} AND deleted = 0 LIMIT 1")
    @Nullable Appointment selectByUserAndIdemKey(@Param("userId") Long userId, @Param("idemKey") String idemKey);

    @Select("SELECT id FROM appointment "
            + "WHERE deleted = 0 AND status = 0 AND pay_status = 0 AND (expires_at <= NOW() "
            + "OR (expires_at IS NULL AND create_time <= #{cutoff})) "
            + "ORDER BY id")
    List<Long> selectUnpaidOverdueIds(@Param("cutoff") LocalDateTime cutoff);

    @Select("SELECT id FROM appointment "
            + "WHERE deleted = 0 AND status = 0 AND pay_status = 1 "
            + "AND (checkin_deadline <= NOW() OR (checkin_deadline IS NULL AND appointment_date < CURDATE())) "
            + "AND checked_in_at IS NULL AND COALESCE(payment_state, '') <> 'VERIFYING' ORDER BY id")
    List<Long> selectStaleVisitIds();

    // 原因: doctorId 参数为 null 时统计全院，非 null 仅统计该医生，显式指定 jdbcType=BIGINT 防驱动 setNull 报错
    @Select("""
            SELECT DATE_FORMAT(appointment_date, '%Y-%m-%d') AS day,
                   COUNT(*)                                  AS cnt,
                   IFNULL(SUM(CASE WHEN pay_status = 1 THEN amount ELSE 0 END), 0) AS income
            FROM appointment
            WHERE deleted = 0
              AND (#{doctorId,jdbcType=BIGINT} IS NULL OR doctor_id = #{doctorId,jdbcType=BIGINT})
              AND appointment_date BETWEEN DATE_SUB(CURDATE(), INTERVAL #{days} DAY) AND CURDATE()
            GROUP BY day ORDER BY day
            """)
    List<DailyTrendItemVo> statDaily(@Param("days") int days, @Param("doctorId") @Nullable Long doctorId);

    @Select("""
            SELECT status, COUNT(*) AS cnt FROM appointment
            WHERE deleted = 0
              AND (#{doctorId,jdbcType=BIGINT} IS NULL OR doctor_id = #{doctorId,jdbcType=BIGINT})
              AND appointment_date BETWEEN DATE_SUB(CURDATE(), INTERVAL #{days} DAY) AND CURDATE()
            GROUP BY status ORDER BY status
            """)
    List<StatusCountVo> statStatus(@Param("days") int days, @Param("doctorId") @Nullable Long doctorId);

    @Select("""
            SELECT dep.name AS name, COUNT(*) AS cnt
            FROM appointment a JOIN department dep ON dep.id = a.department_id
            WHERE a.deleted = 0 AND a.status <> 3
              AND (#{doctorId,jdbcType=BIGINT} IS NULL OR a.doctor_id = #{doctorId,jdbcType=BIGINT})
              AND a.appointment_date BETWEEN DATE_SUB(CURDATE(), INTERVAL #{days} DAY) AND CURDATE()
            GROUP BY dep.name ORDER BY cnt DESC
            """)
    List<NamedCountVo> statDepartment(@Param("days") int days, @Param("doctorId") @Nullable Long doctorId);

    @Select("""
            SELECT d.name AS name, COUNT(*) AS cnt
            FROM appointment a JOIN doctor d ON d.id = a.doctor_id
            WHERE a.deleted = 0 AND a.status = 2
              AND a.appointment_date BETWEEN DATE_SUB(CURDATE(), INTERVAL #{days} DAY) AND CURDATE()
            GROUP BY d.id, d.name ORDER BY cnt DESC LIMIT #{limit}
            """)
    List<NamedCountVo> statTopDoctors(@Param("days") int days, @Param("limit") int limit);

    @Select("""
            <script>
            SELECT schedule_id AS scheduleId, COUNT(*) AS refCount
            FROM appointment
            WHERE deleted = 0 AND
            <choose>
              <when test='scheduleIds != null and scheduleIds.size() > 0'>
                schedule_id IN
                <foreach collection='scheduleIds' item='sid' open='(' separator=',' close=')'>#{sid}</foreach>
              </when>
              <otherwise>1 = 0</otherwise>
            </choose>
            GROUP BY schedule_id
            </script>
            """)
    List<ScheduleRefCount> countRefsByScheduleIds(@Param("scheduleIds") Collection<Long> scheduleIds);

    record ScheduleRefCount(Long scheduleId, long refCount) {
    }

    // 原因: 统一用 CURDATE() 与 IFNULL(SUM, 0) 一次聚合今日五格，避免 JVM/DB 时区偏差与 null 拆箱异常
    @Select("""
            SELECT COUNT(*)                                                                AS orders,
                   IFNULL(SUM(status = 0), 0)                                             AS pending,
                   IFNULL(SUM(status = 1), 0)                                             AS accepted,
                   IFNULL(SUM(status = 2), 0)                                             AS finished,
                   IFNULL(SUM(CASE WHEN pay_status = 1 THEN amount ELSE 0 END), 0)        AS income
            FROM appointment
            WHERE deleted = 0 AND appointment_date = CURDATE()
              AND (#{doctorId,jdbcType=BIGINT} IS NULL OR doctor_id = #{doctorId,jdbcType=BIGINT})
            """)
    @Nullable TodayCard todayCard(@Param("doctorId") @Nullable Long doctorId);

    @Data
    class TodayCard {
        private long orders;
        private long pending;
        private long accepted;
        private long finished;
        private @Nullable BigDecimal income;
    }

    @Select("""
            SELECT COUNT(DISTINCT user_id) AS users, COUNT(DISTINCT pet_id) AS pets
            FROM (
                SELECT user_id, pet_id, doctor_id FROM appointment WHERE deleted=0 AND status IN (1,2)
                UNION ALL
                SELECT user_id, pet_id, doctor_id FROM consult_session WHERE start_time IS NOT NULL AND moderate_status=0
            ) served
            WHERE (#{doctorId,jdbcType=BIGINT} IS NULL OR doctor_id = #{doctorId,jdbcType=BIGINT})
            """)
    @Nullable ServedCount countServed(@Param("doctorId") @Nullable Long doctorId);

    @Select("""
            SELECT COALESCE(SUM(IF(pay_status IN (1,2),amount,0)),0) received,
                   COALESCE(SUM(IF(pay_status=2,amount,0)),0) refunded,
                   COALESCE(SUM(IF(pay_status=1 AND refund_status IN ('PENDING','FAILED','MANUAL'),amount,0)),0) refunding,
                   COALESCE(SUM(IF(pay_status=1,amount,0)),0) net,
                   COALESCE(SUM(cancel_by='USER'),0) patientCancelled,
                   COALESCE(SUM(cancel_by IN ('ADMIN','DOCTOR','CLINIC')),0) clinicCancelled,
                   COALESCE(SUM(cancel_by='SYSTEM'),0) timedOut
            FROM appointment WHERE deleted=0 AND appointment_date=CURDATE()
              AND (#{doctorId,jdbcType=BIGINT} IS NULL OR doctor_id = #{doctorId,jdbcType=BIGINT})
            """)
    com.yuzhua.vo.@Nullable DailySettlementVo settlement(@Param("doctorId") @Nullable Long doctorId);

    @Data
    class ServedCount {
        private @Nullable Long users;
        private @Nullable Long pets;
    }
}
