package com.yuzhua.service;

@FunctionalInterface
public interface FileGrantPolicy {
    boolean canReadHistory(long doctorId, long petId);
}
