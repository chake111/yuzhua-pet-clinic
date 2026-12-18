package com.yuzhua.service;

import org.jspecify.annotations.Nullable;

public interface FileBinder {
    String PREFIX = "/api/common/files/";
    String SUFFIX = "/access";

    void bind(String ref, String purpose, Long targetId, @Nullable Long clinicId);
}
