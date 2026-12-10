package com.yuzhua.domain.policy;

import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.ConsultSessionStatus;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

class ConsultPolicyTest {

    @Test
    void participantsSeeNormalSessionsAndModerationPreservesAccessOrdering() {
        ConsultPolicy.assertParticipantAccess(10L, null, 10L, 20L, null);
        ConsultPolicy.assertParticipantAccess(null, 20L, 10L, 20L, ConsultModerationStatus.NORMAL);
        assertThat(assertThrows(BizException.class,
                () -> ConsultPolicy.assertParticipantAccess(null, null, null, null, null)).getCode()).isEqualTo(403);
        assertThat(assertThrows(BizException.class,
                () -> ConsultPolicy.assertParticipantAccess(20L, null, 10L, 20L, ConsultModerationStatus.VIOLATION))
                .getCode()).isEqualTo(403);
        assertThat(assertThrows(BizException.class,
                () -> ConsultPolicy.assertParticipantAccess(10L, null, 10L, 20L, ConsultModerationStatus.VIOLATION))
                .getCode()).isEqualTo(404);
    }

    @Test
    void onlyDoctorsAcceptPendingOrCloseActiveSessionsAndClosedSessionsRejectWrites() {
        ConsultPolicy.assertCanAccept(ConsultSessionStatus.PENDING, true);
        ConsultPolicy.assertCanClose(ConsultSessionStatus.PENDING, false);
        ConsultPolicy.assertCanClose(ConsultSessionStatus.ACTIVE, true);
        ConsultPolicy.assertCanSend(ConsultSessionStatus.ACTIVE);
        ConsultPolicy.assertCanSend(ConsultSessionStatus.PENDING);
        assertThat(assertThrows(BizException.class, () -> ConsultPolicy.assertCanAccept(ConsultSessionStatus.PENDING, false))
                .getCode()).isEqualTo(403);
        assertThrows(BizException.class, () -> ConsultPolicy.assertCanAccept(ConsultSessionStatus.ACTIVE, true));
        assertThrows(BizException.class, () -> ConsultPolicy.assertCanClose(ConsultSessionStatus.ACTIVE, false));
        assertThrows(BizException.class, () -> ConsultPolicy.assertCanClose(ConsultSessionStatus.CLOSED, true));
        assertThrows(BizException.class, () -> ConsultPolicy.assertCanSend(ConsultSessionStatus.CLOSED));
    }

    @Test
    void messageTypesRespectRoleContentLimitsAndPreviewBoundaries() {
        assertThat(ConsultPolicy.validateMessageType(null, false)).isEqualTo(ConsultMsgType.TEXT);
        assertThat(ConsultPolicy.validateMessageType(ConsultMsgType.IMAGE, false)).isEqualTo(ConsultMsgType.IMAGE);
        assertThat(ConsultPolicy.validateMessageType(ConsultMsgType.SUGGEST, true)).isEqualTo(ConsultMsgType.SUGGEST);
        assertThrows(BizException.class, () -> ConsultPolicy.validateMessageType(ConsultMsgType.SUGGEST, false));
        assertThrows(BizException.class, () -> ConsultPolicy.validateMessageType(ConsultMsgType.SYSTEM, true));
        assertThrows(BizException.class, () -> ConsultPolicy.validateMessageContent(ConsultMsgType.TEXT, null));
        assertThat(ConsultPolicy.validateMessageContent(ConsultMsgType.SUGGEST, null)).isEmpty();
        assertThat(ConsultPolicy.validateMessageContent(ConsultMsgType.TEXT, " 问诊 ")).isEqualTo("问诊");
        assertMessageLimit(ConsultMsgType.TEXT, 1000);
        assertMessageLimit(ConsultMsgType.IMAGE, 255);
        assertMessageLimit(ConsultMsgType.SUGGEST, 500);
        assertThat(ConsultPolicy.buildPreview(ConsultMsgType.IMAGE, "/api/uploads/a.png")).isEqualTo("[图片]");
        assertThat(ConsultPolicy.buildPreview(ConsultMsgType.SUGGEST, "")).isEqualTo("[建议到院就医]");
        assertThat(ConsultPolicy.buildPreview(ConsultMsgType.SUGGEST, "今天")).isEqualTo("[建议到院就医] 今天");
        assertThat(ConsultPolicy.buildPreview(ConsultMsgType.TEXT, "x".repeat(100))).isEqualTo("x".repeat(100));
        assertThat(ConsultPolicy.buildPreview(ConsultMsgType.TEXT, "x".repeat(101))).isEqualTo("x".repeat(100) + "…");
    }

    private static void assertMessageLimit(ConsultMsgType type, int limit) {
        assertThat(ConsultPolicy.validateMessageContent(type, "x".repeat(limit))).hasSize(limit);
        assertThrows(BizException.class, () -> ConsultPolicy.validateMessageContent(type, "x".repeat(limit + 1)));
    }
}
