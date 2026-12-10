package com.yuzhua.domain.policy;

import com.yuzhua.common.BizException;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.ConsultSessionStatus;
import org.jspecify.annotations.Nullable;

public final class ConsultPolicy {

    private ConsultPolicy() {
    }

    private static final int MAX_TEXT_LEN = 1000;
    private static final int MAX_SUGGEST_LEN = 500;
    private static final int PREVIEW_LEN = 100;
    private static final int MAX_IMAGE_URL_LEN = 255;

    public static void assertParticipantAccess(@Nullable Long viewerUserId, @Nullable Long viewerDoctorId, @Nullable Long userId,
                                               @Nullable Long sessionDoctorId, @Nullable ConsultModerationStatus moderation) {
        boolean member = (viewerUserId != null && viewerUserId.equals(userId))
                || (viewerDoctorId != null && viewerDoctorId.equals(sessionDoctorId));
        if (!member) {
            throw BizException.forbidden("只有患者本人和接诊医生能进入这个会话");
        }
        // 原因: 被处置的会话对参与方视同不存在，与列表过滤口径一致；管理员审计走 historyForViewer
        if (moderation != null && moderation != ConsultModerationStatus.NORMAL) {
            throw BizException.notFound("问诊会话");
        }
    }

    public static void assertCanAccept(@Nullable ConsultSessionStatus status, boolean byDoctor) {
        if (!byDoctor) {
            throw BizException.forbidden("只有接诊医生能点接诊");
        }
        if (status != ConsultSessionStatus.PENDING) {
            throw new BizException("这个会话不在待接诊状态");
        }
    }

    public static void assertCanClose(@Nullable ConsultSessionStatus status, boolean byDoctor) {
        if (status == ConsultSessionStatus.CLOSED) {
            throw new BizException("会话已经结束了");
        }
        if (!byDoctor && status == ConsultSessionStatus.ACTIVE) {
            throw new BizException("医生已接诊，等医生结束本次问诊");
        }
    }

    public static void assertCanSend(@Nullable ConsultSessionStatus status) {
        if (status == ConsultSessionStatus.CLOSED) {
            throw new BizException("问诊已结束，会话已关闭");
        }
    }

    public static ConsultMsgType validateMessageType(@Nullable ConsultMsgType msgType, boolean byDoctor) {
        ConsultMsgType type = msgType == null ? ConsultMsgType.TEXT : msgType;
        if (type == ConsultMsgType.SYSTEM) {
            throw new BizException("消息类型只支持 TEXT、IMAGE 或 SUGGEST");
        }
        if (type == ConsultMsgType.SUGGEST && !byDoctor) {
            throw new BizException("只有医生能发起到院建议");
        }
        return type;
    }

    public static String validateMessageContent(ConsultMsgType type, @Nullable String content) {
        String text = content == null ? "" : content.trim();
        // 原因: 到院建议卡片本身已表达就医意图，允许附言为空；其余类型不允许空消息
        if (text.isEmpty() && type != ConsultMsgType.SUGGEST) {
            throw new BizException("消息内容不能为空");
        }
        if (type == ConsultMsgType.TEXT && text.length() > MAX_TEXT_LEN) {
            throw new BizException("单条消息不超过 " + MAX_TEXT_LEN + " 字");
        }
        if (type == ConsultMsgType.IMAGE && text.length() > MAX_IMAGE_URL_LEN) {
            throw new BizException("图片地址过长");
        }
        if (type == ConsultMsgType.SUGGEST && text.length() > MAX_SUGGEST_LEN) {
            throw new BizException("到院建议不超过 " + MAX_SUGGEST_LEN + " 字");
        }
        return text;
    }

    public static String buildPreview(ConsultMsgType type, String text) {
        if (type == ConsultMsgType.IMAGE) {
            return "[图片]";
        }
        if (type == ConsultMsgType.SUGGEST) {
            String hint = "[建议到院就医]";
            return text.isEmpty() ? hint : hint + " " + clip(text);
        }
        return clip(text);
    }

    private static String clip(String text) {
        return text.length() <= PREVIEW_LEN ? text : text.substring(0, PREVIEW_LEN) + "…";
    }
}
