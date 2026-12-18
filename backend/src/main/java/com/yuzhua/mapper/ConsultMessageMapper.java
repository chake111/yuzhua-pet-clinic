package com.yuzhua.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.yuzhua.domain.enums.ConsultSenderRole;
import com.yuzhua.entity.ConsultMessage;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.jspecify.annotations.Nullable;

import java.util.List;

public interface ConsultMessageMapper extends BaseMapper<ConsultMessage> {

    @Select("SELECT * FROM consult_message WHERE id = #{id} FOR UPDATE")
    @Nullable ConsultMessage selectByIdForUpdate(@Param("id") Long id);

    @Select("""
            SELECT * FROM consult_message
            WHERE session_id = #{sessionId} AND hidden = 0
            ORDER BY id DESC
            LIMIT 1
            FOR UPDATE
            """)
    @Nullable ConsultMessage selectLastVisibleForUpdate(@Param("sessionId") Long sessionId);

    @Select("""
            SELECT MAX(id) FROM consult_message
            WHERE session_id = #{sessionId} AND sender_role = #{peerRole}
              AND hidden = 0 AND is_read = 0
            """)
    @Nullable Long latestUnreadPeerId(@Param("sessionId") Long sessionId,
                                       @Param("peerRole") ConsultSenderRole peerRole);

    @Select("""
            SELECT id FROM consult_message
            WHERE session_id = #{sessionId} AND sender_role = #{peerRole}
              AND hidden = 0 AND is_read = 0
              AND id > #{afterId} AND id <= #{maxId}
            ORDER BY id LIMIT #{limit} FOR UPDATE
            """)
    List<Long> unreadPeerIdsForUpdate(@Param("sessionId") Long sessionId,
                                      @Param("peerRole") ConsultSenderRole peerRole,
                                      @Param("afterId") long afterId,
                                      @Param("maxId") long maxId,
                                      @Param("limit") int limit);

    @Update("""
            <script>
            UPDATE consult_message SET is_read = 1
            WHERE session_id = #{sessionId} AND sender_role = #{peerRole}
              AND hidden = 0 AND is_read = 0
              AND id IN
              <foreach collection="ids" item="id" open="(" separator="," close=")">
                #{id}
              </foreach>
            </script>
            """)
    int markPeerRead(@Param("sessionId") Long sessionId,
                     @Param("peerRole") ConsultSenderRole peerRole,
                     @Param("ids") List<Long> ids);
}
