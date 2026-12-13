package com.yuzhua.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.yuzhua.entity.Notice;
import org.apache.ibatis.annotations.Select;
import org.jspecify.annotations.Nullable;

public interface NoticeMapper extends BaseMapper<Notice> {
    @Select("SELECT id FROM clinic WHERE status=1 ORDER BY id LIMIT 1 FOR UPDATE")
    @Nullable Long mainClinic();

}
