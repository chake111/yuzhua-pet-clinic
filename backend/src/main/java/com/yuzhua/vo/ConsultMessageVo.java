package com.yuzhua.vo;

import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.ConsultSenderRole;
import org.jspecify.annotations.Nullable;

import java.time.LocalDateTime;

public record ConsultMessageVo(
        Long id,
        Long sessionId,
        Long senderId,
        ConsultSenderRole senderRole,
        @Nullable String senderName,
        @Nullable String senderAvatar,
        ConsultMsgType msgType,
        String content,
        @Nullable Integer isRead,
        @Nullable Integer hidden,
        @Nullable String hiddenReason,
        @Nullable Long hiddenBy,
        @Nullable LocalDateTime hiddenTime,
        @Nullable LocalDateTime createTime,
        @Nullable String clientMessageId,
        @Nullable Long serviceItemId
) {
    public ConsultMessageVo(Long id, Long sessionId, Long senderId, ConsultSenderRole senderRole,
                            @Nullable String senderName, @Nullable String senderAvatar, ConsultMsgType msgType,
                            String content, @Nullable Integer isRead, @Nullable Integer hidden,
                            @Nullable String hiddenReason, @Nullable Long hiddenBy, @Nullable LocalDateTime hiddenTime,
                            @Nullable LocalDateTime createTime) {
        this(id, sessionId, senderId, senderRole, senderName, senderAvatar, msgType, content, isRead, hidden,
                hiddenReason, hiddenBy, hiddenTime, createTime, null, null);
    }
}
