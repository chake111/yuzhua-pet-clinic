package com.yuzhua.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.yuzhua.entity.DoctorSchedule;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.jspecify.annotations.Nullable;

public interface DoctorScheduleMapper extends BaseMapper<DoctorSchedule> {

    @Update("UPDATE doctor_schedule SET remain_num = remain_num - 1, "
            + "last_queue_no = last_queue_no + 1 "
            + "WHERE id = #{id} AND status = 1 AND remain_num > 0 AND clinic_cancelled_at IS NULL "
            + "AND NOW() < COALESCE(booking_cutoff, TIMESTAMP(work_date, end_time) - INTERVAL 60 MINUTE)")
    int tryOccupy(@Param("id") Long id);

    @Select("SELECT last_queue_no FROM doctor_schedule WHERE id = #{id} FOR UPDATE")
    @Nullable Integer selectLastQueueNoForUpdate(@Param("id") Long id);

    @Update("UPDATE doctor_schedule SET remain_num = LEAST(remain_num + 1, total_num) "
            + "WHERE id = #{id}")
    int release(@Param("id") Long id);

    @Select("SELECT * FROM doctor_schedule WHERE id = #{id} FOR UPDATE")
    @Nullable DoctorSchedule selectByIdForUpdate(@Param("id") Long id);
}
