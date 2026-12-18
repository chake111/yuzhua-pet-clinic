package com.yuzhua.security;

import io.jsonwebtoken.io.AbstractSerializer;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.io.OutputStream;
import java.util.Map;

public class Jackson3JwtSerializer extends AbstractSerializer<Map<String, ?>> {

    private static final ObjectMapper MAPPER = JsonMapper.builder().build();

    @Override
    protected void doSerialize(Map<String, ?> value, OutputStream out) {
        MAPPER.writeValue(out, value);
    }
}
