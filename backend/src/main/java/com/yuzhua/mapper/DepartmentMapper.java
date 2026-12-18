package com.yuzhua.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.yuzhua.entity.Department;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

public interface DepartmentMapper extends BaseMapper<Department> {

    @Select("SELECT * FROM department WHERE id = #{id} AND deleted = 0 FOR UPDATE")
    Department selectByIdForUpdate(@Param("id") Long id);
}
