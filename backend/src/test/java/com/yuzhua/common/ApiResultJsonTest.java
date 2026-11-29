package com.yuzhua.common;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.yuzhua.vo.UploadVo;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ApiResultJsonTest {

    private final JsonMapper mapper = JsonMapper.builder()
            .changeDefaultPropertyInclusion(v -> v.withValueInclusion(JsonInclude.Include.NON_NULL))
            .build();

    @Test
    void resultRequiresNonNullDataAndSerializesData() {
        assertThrows(NullPointerException.class, () -> Result.ok(null));
        ApiResult result = Result.ok("上传成功", new UploadVo("/api/uploads/a.png"));
        JsonNode node = mapper.readTree(mapper.writeValueAsString(result));
        assertEquals(200, node.get("code").asInt());
        assertEquals("上传成功", node.get("msg").asString());
        assertEquals("/api/uploads/a.png", node.get("data").get("url").asString());
    }

    @Test
    void optionalResultOmitsNullDataAndIncludesPresentData() {
        ApiResult empty = OptionalResult.of(null);
        JsonNode emptyNode = mapper.readTree(mapper.writeValueAsString(empty));
        assertEquals(200, emptyNode.get("code").asInt());
        assertFalse(emptyNode.has("data"));

        ApiResult present = OptionalResult.of(new UploadVo("/api/uploads/b.png"));
        JsonNode presentNode = mapper.readTree(mapper.writeValueAsString(present));
        assertTrue(presentNode.has("data"));
        assertEquals("/api/uploads/b.png", presentNode.get("data").get("url").asString());
    }

    @Test
    void emptyResultOmitsDataFieldForOkAndFail() {
        ApiResult ok = EmptyResult.ok("已保存");
        JsonNode okNode = mapper.readTree(mapper.writeValueAsString(ok));
        assertEquals(200, okNode.get("code").asInt());
        assertEquals("已保存", okNode.get("msg").asString());
        assertFalse(okNode.has("data"));

        ApiResult fail = EmptyResult.fail(403, "无权限");
        JsonNode failNode = mapper.readTree(mapper.writeValueAsString(fail));
        assertEquals(403, failNode.get("code").asInt());
        assertFalse(failNode.has("data"));
    }

    @Test
    void pageResultCopiesRecordsDefensively() {
        List<String> mutable = new ArrayList<>(List.of("a", "b"));
        PageResult<String> page = new PageResult<>(mutable, 2L, 1L, 10L, 1L);
        mutable.add("c");
        assertEquals(List.of("a", "b"), page.records());
        assertThrows(UnsupportedOperationException.class, () -> page.records().add("d"));
    }
}
