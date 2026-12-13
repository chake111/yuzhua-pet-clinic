package com.yuzhua.contract;

import com.yuzhua.common.GlobalExceptionHandler;
import com.yuzhua.config.JacksonConfig;
import com.yuzhua.config.OpenApiConfig;
import com.yuzhua.props.BrandProperties;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.beans.BeansException;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.beans.factory.config.ConfigurableListableBeanFactory;
import org.springframework.beans.factory.support.BeanDefinitionRegistry;
import org.springframework.beans.factory.support.BeanDefinitionRegistryPostProcessor;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration;
import org.springframework.boot.jdbc.autoconfigure.DataSourceTransactionManagerAutoConfiguration;
import org.springframework.boot.jdbc.autoconfigure.JdbcTemplateAutoConfiguration;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.ComponentScan;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.SerializationFeature;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import java.lang.reflect.Constructor;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Tag("meta")
@SpringBootTest(
        classes = OpenApiContractTest.MinimalOpenApiConfig.class,
        properties = {
                "spring.main.banner-mode=off",
                "springdoc.enable-default-api-docs=true",
                "springdoc.api-docs.version=openapi_3_1",
                "management.endpoint.health.group.readiness.include=readinessState"
        })
@AutoConfigureMockMvc(addFilters = false)
public class OpenApiContractTest {

    private static final List<String> WS_CLIENT_FRAMES = List.of(
            "AuthFrame", "SubscribeFrame", "ChatFrame", "ReadFrame", "PingFrame");
    private static final List<String> WS_SERVER_FRAMES = List.of(
            "ReadyFrame", "HistoryFrame", "MsgFrame", "AckFrame", "ReadReceiptFrame",
            "PresenceFrame", "SessionFrame", "MessageVisibilityFrame", "ModerationFrame",
            "ErrorFrame", "PongFrame");
    private static final Set<String> WRITE_METHODS = Set.of("post", "put", "patch", "delete");

    @org.springframework.beans.factory.annotation.Autowired
    private MockMvc mockMvc;

    private final JsonMapper mapper = JsonMapper.builder()
            .enable(SerializationFeature.INDENT_OUTPUT)
            .build();

    @Test
    void generatedOpenApiMatchesCommittedContractAndSecurityRules() throws Exception {
        String raw = mockMvc.perform(get("/v3/api-docs"))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString(StandardCharsets.UTF_8);

        JsonNode root = mapper.readTree(raw);
        String normalized = toCanonicalLfJson(mapper, root);

        assertContractInvariants(root);

        Path contractPath = resolveContractPath();
        if ("true".equals(System.getProperty("openapi.update"))) {
            Files.createDirectories(contractPath.getParent());
            Files.writeString(contractPath, normalized, StandardCharsets.UTF_8);
        }
        assertThat(Files.exists(contractPath))
                .as("contracts/openapi.json must exist; run -Dopenapi.update=true")
                .isTrue();
        String committed = Files.readString(contractPath, StandardCharsets.UTF_8);
        assertThat(committed).doesNotContain("\r");
        assertThat(normalized).isEqualTo(committed);
    }

    @Test
    void patchOperationsBindJsonAndRejectMissingFieldsEvenWithQueryParameters() throws Exception {
        Map<String, String> bodies = Map.of(
                "/admin/consult/message/1/hidden", "{\"hidden\":0}",
                "/admin/consult/1/moderate", "{\"moderateStatus\":2,\"reason\":\"违规\"}",
                "/admin/department/1/status", "{\"status\":0}",
                "/admin/doctor/1/status", "{\"status\":1}",
                "/admin/notice/1/status", "{\"status\":2}",
                "/admin/review/1/status", "{\"status\":0}",
                "/admin/user/1/status", "{\"status\":1}");
        for (Map.Entry<String, String> request : bodies.entrySet()) {
            mockMvc.perform(patch(request.getKey()).contentType(MediaType.APPLICATION_JSON).content(request.getValue()))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(200));
            mockMvc.perform(patch(request.getKey()).contentType(MediaType.APPLICATION_JSON).content("{}")
                            .queryParam("status", "1").queryParam("hidden", "0").queryParam("moderateStatus", "2"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(400));
        }
    }

    private void assertContractInvariants(JsonNode root) {
        assertThat(root.path("openapi").asString()).isEqualTo("3.1.0");
        assertThat(root.path("servers").get(0).path("url").asString()).isEqualTo("/api");
        assertOperationMetadata(root.path("paths"));

        JsonNode schemas = root.path("components").path("schemas");
        for (String vo : List.of("HomeVo", "DashboardVo", "DailyTrendItemVo", "StatusCountVo",
                "NamedCountVo", "ScheduleBatchSummaryVo", "UploadVo", "UserDetailVo", "ResultAppointmentVo")) {
            assertThat(schemas.path(vo).path("required").size())
                    .as(vo + " must declare required fields")
                    .isGreaterThan(0);
        }
        assertThat(schemas.path("AppointmentVo").path("required").toString()).doesNotContain("handoverPending");
        assertThat(schemas.path("VisitFollowUpVo").path("required").toString()).doesNotContain("contactRecorded");
        List<String> optReq = new ArrayList<>();
        schemas.path("OptionalResultMedicalRecordVo").path("required").forEach(n -> optReq.add(n.asString()));
        assertThat(optReq).containsExactlyInAnyOrder("code", "msg");

        for (String numEnum : List.of("AppointmentStatus", "EnableStatus", "PayStatus",
                "SchedulePeriod", "ConsultModerationStatus", "ConsultSessionStatus",
                "ConsultType", "NoticeStatus", "NoticeType")) {
            JsonNode enumSchema = schemas.path(numEnum);
            assertThat(enumSchema.path("type").asString()).isEqualTo("integer");
            assertThat(enumSchema.path("enum").get(0).isIntegralNumber()).isTrue();
        }

        assertUnionAndSubframes(schemas, "ConsultWsClientFrame", WS_CLIENT_FRAMES);
        assertUnionAndSubframes(schemas, "ConsultWsServerFrame", WS_SERVER_FRAMES);

        Set<String> responseSchemas = collectResponseSchemas(root);
        assertThat(responseSchemas).contains("DoctorVo", "HomeVo", "ReviewVo", "UserVo");
        assertNoSensitiveResponseFields(schemas, responseSchemas);
        for (String pubSchema : collectReachableSchemas(schemas, Set.of("DoctorVo", "HomeVo"))) {
            assertThat(schemas.path(pubSchema).path("properties").has("phone"))
                    .as("public schema " + pubSchema + " must not expose phone")
                    .isFalse();
        }
        assertThat(schemas.path("ReviewVo").path("properties").has("userId")).isFalse();
        assertThat(schemas.path("UserVo").path("properties").has("phone")).isTrue();
    }

    private static void assertOperationMetadata(JsonNode paths) {
        Set<String> ids = new HashSet<>();
        paths.properties().forEach(path -> path.getValue().properties().forEach(entry -> {
            String method = entry.getKey();
            if (!method.equals("get") && !WRITE_METHODS.contains(method)) {
                return;
            }
            String context = method + " " + path.getKey();
            JsonNode operation = entry.getValue();
            String id = operation.path("operationId").asString();
            assertThat(id).as(context).isNotBlank().doesNotMatch(".*_\\d+$");
            assertThat(ids.add(id)).as("duplicate operationId %s for %s", id, context).isTrue();
            if (WRITE_METHODS.contains(method)) {
                assertThat(operation.path("parameters")).as(context)
                        .noneMatch(parameter -> parameter.path("in").asString().equals("query"));
            }
        }));
    }

    @Test
    void sensitiveFieldsInReachableResponseSchemasFailTheGate() {
        for (String field : List.of("password", "tokenVersion")) {
            ObjectNode root = mapper.createObjectNode();
            root.putObject("paths").putObject("/client/test").putObject("get").putObject("responses")
                    .putObject("200").putObject("content").putObject("application/json").putObject("schema")
                    .put("$ref", "#/components/schemas/ResultFixture");
            ObjectNode schemas = root.putObject("components").putObject("schemas");
            schemas.putObject("ResultFixture").putObject("properties").putObject("data")
                    .put("$ref", "#/components/schemas/NestedFixture");
            schemas.putObject("NestedFixture").putObject("properties").putObject(field).put("type", "string");
            assertThatThrownBy(() -> assertNoSensitiveResponseFields(schemas, collectResponseSchemas(root)))
                    .isInstanceOf(AssertionError.class).hasMessageContaining("must not expose " + field);
        }
    }

    private static void assertNoSensitiveResponseFields(JsonNode schemas, Set<String> responseSchemas) {
        for (String schemaName : responseSchemas) {
            JsonNode props = schemas.path(schemaName).path("properties");
            for (String banned : List.of("password", "tokenVersion", "deleted", "idemKey")) {
                assertThat(props.has(banned))
                        .as("response schema " + schemaName + " must not expose " + banned)
                        .isFalse();
            }
        }
    }

    private static void assertUnionAndSubframes(JsonNode schemas, String unionName, List<String> frameNames) {
        JsonNode union = schemas.path(unionName);
        assertThat(union.path("oneOf").size()).isEqualTo(frameNames.size());
        JsonNode mapping = union.path("discriminator").path("mapping");
        assertThat(mapping.size()).isEqualTo(frameNames.size());
        for (String frame : frameNames) {
            JsonNode frameSchema = schemas.path(frame);
            assertThat(frameSchema.path("properties").path("type").path("enum").size()).isEqualTo(1);
            List<String> req = new ArrayList<>();
            frameSchema.path("required").forEach(n -> req.add(n.asString()));
            assertThat(req).contains("type");
        }
    }

    private static Set<String> collectResponseSchemas(JsonNode root) {
        Set<String> seeds = new HashSet<>();
        JsonNode paths = root.path("paths");
        paths.properties().forEach(pathEntry -> pathEntry.getValue().properties().forEach(opEntry -> {
            JsonNode responses = opEntry.getValue().path("responses");
            responses.properties().forEach(respEntry -> {
                if (respEntry.getKey().startsWith("2")) {
                    extractSchemaRefs(respEntry.getValue(), seeds);
                }
            });
        }));
        return collectReachableSchemas(root.path("components").path("schemas"), seeds);
    }

    private static Set<String> collectReachableSchemas(JsonNode schemas, Set<String> seeds) {
        Set<String> visited = new HashSet<>();
        Deque<String> queue = new ArrayDeque<>(seeds);
        while (!queue.isEmpty()) {
            String name = queue.poll();
            if (!visited.add(name)) {
                continue;
            }
            Set<String> next = new HashSet<>();
            extractSchemaRefs(schemas.path(name), next);
            for (String candidate : next) {
                if (!visited.contains(candidate)) {
                    queue.add(candidate);
                }
            }
        }
        return visited;
    }

    private static void extractSchemaRefs(JsonNode node, Set<String> out) {
        if (node == null || node.isMissingNode()) {
            return;
        }
        if (node.isObject()) {
            JsonNode ref = node.get("$ref");
            if (ref != null && ref.isString()) {
                String val = ref.asString();
                String prefix = "#/components/schemas/";
                if (val.startsWith(prefix)) {
                    out.add(val.substring(prefix.length()));
                }
            }
            node.properties().forEach(e -> extractSchemaRefs(e.getValue(), out));
        } else if (node.isArray()) {
            for (JsonNode item : node) {
                extractSchemaRefs(item, out);
            }
        }
    }

    public static String toCanonicalLfJson(JsonMapper mapper, JsonNode node) {
        JsonNode sorted = sortKeys(mapper, node);
        String text = mapper.writeValueAsString(sorted).replace("\r\n", "\n");
        return text.endsWith("\n") ? text : text + "\n";
    }

    private static JsonNode sortKeys(JsonMapper mapper, JsonNode node) {
        if (node.isObject()) {
            Map<String, JsonNode> sorted = new TreeMap<>();
            node.properties().forEach(e -> sorted.put(e.getKey(), sortKeys(mapper, e.getValue())));
            ObjectNode out = mapper.createObjectNode();
            sorted.forEach(out::set);
            return out;
        }
        if (node.isArray()) {
            ArrayNode arr = mapper.createArrayNode();
            for (JsonNode child : node) {
                arr.add(sortKeys(mapper, child));
            }
            return arr;
        }
        return node;
    }

    public static Path resolveContractPath() {
        Path direct = Path.of("contracts/openapi.json");
        if (Files.exists(direct) || Files.exists(Path.of("backend"))) {
            return direct;
        }
        return Path.of("../contracts/openapi.json");
    }

    @Configuration
    @EnableAutoConfiguration(exclude = {
            DataSourceAutoConfiguration.class,
            DataSourceTransactionManagerAutoConfiguration.class,
            JdbcTemplateAutoConfiguration.class
    })
    @EnableConfigurationProperties(BrandProperties.class)
    @ComponentScan("com.yuzhua.controller")
    @Import({OpenApiConfig.class, JacksonConfig.class, GlobalExceptionHandler.class})
    static class MinimalOpenApiConfig {

        @Bean
        static BeanDefinitionRegistryPostProcessor controllerDependencyMocker() {
            return new BeanDefinitionRegistryPostProcessor() {
                @Override
                public void postProcessBeanDefinitionRegistry(BeanDefinitionRegistry registry) throws BeansException {
                    // 原因: 离线导出仅需 MVC 元数据，自动为控制器构造依赖注册 Mockito stub
                }

                @Override
                public void postProcessBeanFactory(ConfigurableListableBeanFactory beanFactory) throws BeansException {
                    for (String name : beanFactory.getBeanDefinitionNames()) {
                        BeanDefinition bd = beanFactory.getBeanDefinition(name);
                        String className = bd.getBeanClassName();
                        if (className == null || !className.startsWith("com.yuzhua.controller.")) {
                            continue;
                        }
                        try {
                            Class<?> cls = Class.forName(className);
                            for (Constructor<?> ctor : cls.getDeclaredConstructors()) {
                                for (Class<?> depType : ctor.getParameterTypes()) {
                                    if (beanFactory.getBeanNamesForType(depType).length == 0) {
                                        beanFactory.registerSingleton(
                                                "mock_" + depType.getName(), Mockito.mock(depType));
                                    }
                                }
                            }
                        } catch (ClassNotFoundException ignored) {
                            // 原因: 忽略无法解析的占位定义
                        }
                    }
                }
            };
        }
    }
}
