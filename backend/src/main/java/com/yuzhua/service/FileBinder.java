package com.yuzhua.service;

import org.jspecify.annotations.Nullable;

/** 在持有业务行的事务内，按账号和用途将已验文件绑定到具体记录。 */
public interface FileBinder {
    String PREFIX = "/api/common/files/";
    String SUFFIX = "/access";

    void bind(String ref, String purpose, Long targetId, @Nullable Long clinicId);
}
