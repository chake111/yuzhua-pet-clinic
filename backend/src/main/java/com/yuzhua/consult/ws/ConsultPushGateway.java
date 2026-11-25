package com.yuzhua.consult.ws;

public interface ConsultPushGateway {

    void push(Long sessionId, ConsultWsServerFrame payload);

    void pushModeration(Long sessionId, ConsultWsServerFrame.ModerationFrame payload);
}
