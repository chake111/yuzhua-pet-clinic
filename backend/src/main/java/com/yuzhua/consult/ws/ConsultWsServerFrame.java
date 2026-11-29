package com.yuzhua.consult.ws;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.ConsultSenderRole;
import com.yuzhua.domain.enums.ConsultSessionStatus;
import com.yuzhua.vo.ConsultMessageVo;
import org.jspecify.annotations.Nullable;

import java.util.List;

/** 问诊 WebSocket 服务端下行密封帧（11 类按 type 字段判别的强类型推送契约）。 */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "type")
@JsonSubTypes({
        @JsonSubTypes.Type(value = ConsultWsServerFrame.ReadyFrame.class, name = "READY"),
        @JsonSubTypes.Type(value = ConsultWsServerFrame.HistoryFrame.class, name = "HISTORY"),
        @JsonSubTypes.Type(value = ConsultWsServerFrame.MsgFrame.class, name = "MSG"),
        @JsonSubTypes.Type(value = ConsultWsServerFrame.AckFrame.class, name = "ACK"),
        @JsonSubTypes.Type(value = ConsultWsServerFrame.ReadReceiptFrame.class, name = "READ"),
        @JsonSubTypes.Type(value = ConsultWsServerFrame.PresenceFrame.class, name = "PRESENCE"),
        @JsonSubTypes.Type(value = ConsultWsServerFrame.SessionFrame.class, name = "SESSION"),
        @JsonSubTypes.Type(value = ConsultWsServerFrame.MessageVisibilityFrame.class, name = "MESSAGE_VISIBILITY"),
        @JsonSubTypes.Type(value = ConsultWsServerFrame.ModerationFrame.class, name = "MODERATION"),
        @JsonSubTypes.Type(value = ConsultWsServerFrame.ErrorFrame.class, name = "ERROR"),
        @JsonSubTypes.Type(value = ConsultWsServerFrame.PongFrame.class, name = "PONG")
})
public sealed interface ConsultWsServerFrame
        permits ConsultWsServerFrame.ReadyFrame,
        ConsultWsServerFrame.HistoryFrame,
        ConsultWsServerFrame.MsgFrame,
        ConsultWsServerFrame.AckFrame,
        ConsultWsServerFrame.ReadReceiptFrame,
        ConsultWsServerFrame.PresenceFrame,
        ConsultWsServerFrame.SessionFrame,
        ConsultWsServerFrame.MessageVisibilityFrame,
        ConsultWsServerFrame.ModerationFrame,
        ConsultWsServerFrame.ErrorFrame,
        ConsultWsServerFrame.PongFrame {

    record ReadyFrame(String name) implements ConsultWsServerFrame {
    }

    record HistoryFrame(Long sessionId, List<ConsultMessageVo> messages) implements ConsultWsServerFrame {

        public HistoryFrame {
            messages = List.copyOf(messages);
        }
    }

    record MsgFrame(ConsultMessageVo message) implements ConsultWsServerFrame {
    }

    record AckFrame(Long sessionId, String requestId, ConsultMessageVo message) implements ConsultWsServerFrame {
    }

    record ReadReceiptFrame(Long sessionId, ConsultSenderRole role, List<Long> readMessageIds)
            implements ConsultWsServerFrame {

        public ReadReceiptFrame {
            readMessageIds = List.copyOf(readMessageIds);
        }
    }

    record PresenceFrame(Long sessionId, boolean doctorOnline) implements ConsultWsServerFrame {
    }

    record SessionFrame(
            Long sessionId,
            ConsultSessionStatus status,
            @Nullable String summary,
            @Nullable ConsultMessageVo message
    ) implements ConsultWsServerFrame {
    }

    record MessageVisibilityFrame(
            Long sessionId,
            Long messageId,
            int hidden,
            @Nullable ConsultMessageVo message
    ) implements ConsultWsServerFrame {
    }

    record ModerationFrame(Long sessionId, ConsultModerationStatus moderateStatus) implements ConsultWsServerFrame {
    }

    record ErrorFrame(String msg, @Nullable String requestId) implements ConsultWsServerFrame {
    }

    record PongFrame() implements ConsultWsServerFrame {
    }
}
