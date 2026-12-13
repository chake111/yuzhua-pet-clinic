package com.yuzhua.service;

/** 读取病史图片与读取病史正文共享同一授权边界。 */
@FunctionalInterface
public interface FileGrantPolicy {
    boolean canReadHistory(long doctorId, long petId);
}
