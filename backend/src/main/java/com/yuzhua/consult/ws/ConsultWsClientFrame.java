package com.yuzhua.consult.ws;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import com.yuzhua.domain.enums.ConsultMsgType;
import org.jspecify.annotations.Nullable;

/** 问诊 WebSocket 客户端上行密封帧（按 type 字段判别 AUTH / SUBSCRIBE / CHAT / READ / PING）。 */
@JsonIgnoreProperties(ignoreUnknown = true)
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "type")
@JsonSubTypes({
        @JsonSubTypes.Type(value = ConsultWsClientFrame.AuthFrame.class, name = "AUTH"),
        @JsonSubTypes.Type(value = ConsultWsClientFrame.SubscribeFrame.class, name = "SUBSCRIBE"),
        @JsonSubTypes.Type(value = ConsultWsClientFrame.ChatFrame.class, name = "CHAT"),
        @JsonSubTypes.Type(value = ConsultWsClientFrame.ReadFrame.class, name = "READ"),
        @JsonSubTypes.Type(value = ConsultWsClientFrame.PingFrame.class, name = "PING")
})
public sealed interface ConsultWsClientFrame
        permits ConsultWsClientFrame.AuthFrame,
        ConsultWsClientFrame.SubscribeFrame,
        ConsultWsClientFrame.ChatFrame,
        ConsultWsClientFrame.ReadFrame,
        ConsultWsClientFrame.PingFrame {

    @JsonIgnoreProperties(ignoreUnknown = true)
    record AuthFrame(String token, @Nullable Long sessionId) implements ConsultWsClientFrame {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record SubscribeFrame(Long sessionId) implements ConsultWsClientFrame {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record ChatFrame(
            Long sessionId,
            @Nullable ConsultMsgType msgType,
            @Nullable String content,
            @Nullable String requestId,
            @Nullable String clientMessageId,
            @Nullable Long serviceItemId
    ) implements ConsultWsClientFrame {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record ReadFrame(Long sessionId) implements ConsultWsClientFrame {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record PingFrame() implements ConsultWsClientFrame {
    }
}
