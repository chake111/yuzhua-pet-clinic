package com.yuzhua.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.yuzhua.entity.AdminUser;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.jspecify.annotations.Nullable;

public interface AdminUserMapper extends BaseMapper<AdminUser> {

    @Select("SELECT COUNT(*) FROM demo_workspace WHERE id=#{id} AND id>1 AND state='SHOWCASE' AND expires_at>NOW()")
    boolean activeShowcase(@Param("id") long id);

    String ACTIVE_ACCOUNT = """
            u.workspace_id=d.workspace_id AND u.clinic_id=d.clinic_id AND u.doctor_id=d.id
            AND u.role='DOCTOR' AND u.status=1 AND u.deleted=0
            """;
    String DOCTOR_ACCOUNT = "EXISTS (SELECT 1 FROM admin_user u WHERE " + ACTIVE_ACCOUNT + ")";

    @Select("SELECT COUNT(*) FROM doctor WHERE id=#{doctor} AND status=1 AND deleted=0 AND clinic_id=COALESCE(#{clinic},1)")
    boolean activeDoctorAtClinic(@Param("doctor") @Nullable Long doctor, @Param("clinic") @Nullable Long clinic);

    @Select("SELECT COUNT(*) FROM doctor d WHERE d.id=#{id} AND d.deleted=0 AND " + DOCTOR_ACCOUNT)
    long countStaffedDoctor(@Param("id") Long id);

    @Select("SELECT * FROM admin_user WHERE username = #{username} AND deleted = 0")
    AdminUser selectForLogin(@Param("username") String username);

    @Select("SELECT * FROM admin_user WHERE id = #{id} AND deleted = 0")
    AdminUser selectWithPassword(@Param("id") Long id);
}
