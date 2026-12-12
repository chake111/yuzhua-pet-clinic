package com.yuzhua.consult.ws;

/** 预约释放或排班修改时发布，提交后淘汰旧的预扣状态。 */
public record SlotChanged(Long scheduleId) {
}
