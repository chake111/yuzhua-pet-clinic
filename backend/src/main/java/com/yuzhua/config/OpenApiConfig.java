package com.yuzhua.config;

import com.fasterxml.jackson.databind.JavaType;
import com.yuzhua.consult.ws.ConsultWsClientFrame;
import com.yuzhua.consult.ws.ConsultWsServerFrame;
import com.yuzhua.domain.enums.AdminRole;
import com.yuzhua.domain.enums.AppointmentStatus;
import com.yuzhua.domain.enums.CancelSource;
import com.yuzhua.domain.enums.CodedEnum;
import com.yuzhua.domain.enums.ConsultModerationStatus;
import com.yuzhua.domain.enums.ConsultMsgType;
import com.yuzhua.domain.enums.ConsultSenderRole;
import com.yuzhua.domain.enums.ConsultSessionStatus;
import com.yuzhua.domain.enums.ConsultType;
import com.yuzhua.domain.enums.EnableStatus;
import com.yuzhua.domain.enums.NoticeStatus;
import com.yuzhua.domain.enums.NoticeType;
import com.yuzhua.domain.enums.PayStatus;
import com.yuzhua.domain.enums.SchedulePeriod;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.props.BrandProperties;
import io.swagger.v3.core.converter.AnnotatedType;
import io.swagger.v3.core.converter.ModelConverter;
import io.swagger.v3.core.converter.ModelConverterContext;
import io.swagger.v3.core.converter.ModelConverters;
import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Contact;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.media.Discriminator;
import io.swagger.v3.oas.models.media.Schema;
import io.swagger.v3.oas.models.servers.Server;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import org.jspecify.annotations.Nullable;
import org.springdoc.core.customizers.GlobalOpenApiCustomizer;
import org.springdoc.core.customizers.ParameterCustomizer;
import org.springdoc.core.customizers.PropertyCustomizer;
import org.springdoc.core.models.GroupedOpenApi;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.core.type.classreading.SimpleMetadataReaderFactory;

import java.lang.annotation.Annotation;
import java.lang.reflect.Field;
import java.lang.reflect.RecordComponent;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Configuration
@RequiredArgsConstructor
public class OpenApiConfig {

    private static final List<Class<? extends CodedEnum<?>>> CODED_ENUMS = List.of(
            AdminRole.class,
            AppointmentStatus.class,
            CancelSource.class,
            ConsultModerationStatus.class,
            ConsultMsgType.class,
            ConsultSenderRole.class,
            ConsultSessionStatus.class,
            ConsultType.class,
            EnableStatus.class,
            NoticeStatus.class,
            NoticeType.class,
            PayStatus.class,
            SchedulePeriod.class,
            TokenType.class,
            UserRole.class
    );

    private final BrandProperties brandProperties;

    @Bean
    public OpenAPI yuzhuaOpenAPI() {
        return new OpenAPI()
                .servers(List.of(new Server().url("/api")))
                .info(new Info()
                        .title(brandProperties.getFullName() + " API")
                        .description("单家宠物医院自用：预约挂号 + 在线图文问诊 + 后台接诊工作台")
                        .version("1.0.0")
                        .contact(new Contact().name("yuzhua")));
    }

    @Bean
    public GroupedOpenApi clientApi() {
        return GroupedOpenApi.builder().group("1-用户端").pathsToMatch("/client/**", "/common/**").build();
    }

    @Bean
    public GroupedOpenApi adminApi() {
        return GroupedOpenApi.builder().group("2-管理后台").pathsToMatch("/admin/**").build();
    }

    @Bean
    public PropertyCustomizer jspecifyRequiredPropertyCustomizer() {
        return (property, type) -> {
            if (property == null || type == null || !type.isSchemaProperty()
                    || type.getParent() == null || type.getPropertyName() == null) {
                return property;
            }
            String propName = type.getPropertyName();
            if (hasNullableAnnotation(type.getCtxAnnotations())) {
                removeRequired(type.getParent(), propName);
            } else {
                addRequired(type.getParent(), propName);
            }
            return property;
        };
    }

    @Bean
    public ModelConverter codedEnumModelConverter() {
        return new CodedEnumModelConverter();
    }

    @Bean
    public ParameterCustomizer codedEnumParameterCustomizer() {
        return (parameter, methodParameter) -> {
            if (parameter == null || methodParameter == null) {
                return parameter;
            }
            Class<?> paramType = methodParameter.getParameterType();
            if (paramType.isEnum() && CodedEnum.class.isAssignableFrom(paramType)) {
                parameter.setSchema(new Schema<>().$ref("#/components/schemas/" + paramType.getSimpleName()));
            }
            return parameter;
        };
    }

    @Bean
    public GlobalOpenApiCustomizer wsAndJSpecifyOpenApiCustomizer() {
        return openApi -> {
            if (openApi.getComponents() == null) {
                openApi.setComponents(new Components());
            }
            Map<String, Schema> schemas = openApi.getComponents().getSchemas();
            if (schemas == null) {
                schemas = new LinkedHashMap<>();
                openApi.getComponents().setSchemas(schemas);
            }
            for (Class<? extends CodedEnum<?>> enumClass : CODED_ENUMS) {
                schemas.put(enumClass.getSimpleName(), buildCodedEnumSchema(enumClass));
            }
            registerWsFrames(schemas);
            applyJSpecifyNullabilityToDomainSchemas(schemas);
        };
    }

    private static void registerWsFrames(Map<String, Schema> schemas) {
        ModelConverters converters = new ModelConverters(true);
        converters.addConverter(new CodedEnumModelConverter());

        Map<String, Class<?>> clientFrames = new LinkedHashMap<>();
        clientFrames.put("AUTH", ConsultWsClientFrame.AuthFrame.class);
        clientFrames.put("SUBSCRIBE", ConsultWsClientFrame.SubscribeFrame.class);
        clientFrames.put("CHAT", ConsultWsClientFrame.ChatFrame.class);
        clientFrames.put("READ", ConsultWsClientFrame.ReadFrame.class);
        clientFrames.put("PING", ConsultWsClientFrame.PingFrame.class);

        Map<String, Class<?>> serverFrames = new LinkedHashMap<>();
        serverFrames.put("READY", ConsultWsServerFrame.ReadyFrame.class);
        serverFrames.put("HISTORY", ConsultWsServerFrame.HistoryFrame.class);
        serverFrames.put("MSG", ConsultWsServerFrame.MsgFrame.class);
        serverFrames.put("ACK", ConsultWsServerFrame.AckFrame.class);
        serverFrames.put("READ", ConsultWsServerFrame.ReadReceiptFrame.class);
        serverFrames.put("PRESENCE", ConsultWsServerFrame.PresenceFrame.class);
        serverFrames.put("SESSION", ConsultWsServerFrame.SessionFrame.class);
        serverFrames.put("MESSAGE_VISIBILITY", ConsultWsServerFrame.MessageVisibilityFrame.class);
        serverFrames.put("MODERATION", ConsultWsServerFrame.ModerationFrame.class);
        serverFrames.put("ERROR", ConsultWsServerFrame.ErrorFrame.class);
        serverFrames.put("PONG", ConsultWsServerFrame.PongFrame.class);

        registerUnionFrame(schemas, converters, "ConsultWsClientFrame", clientFrames);
        registerUnionFrame(schemas, converters, "ConsultWsServerFrame", serverFrames);
    }

    private static void registerUnionFrame(Map<String, Schema> schemas, ModelConverters converters,
                                           String unionName, Map<String, Class<?>> subtypes) {
        List<Schema> oneOfRefs = new ArrayList<>();
        Map<String, String> mapping = new LinkedHashMap<>();
        for (Map.Entry<String, Class<?>> entry : subtypes.entrySet()) {
            String typeName = entry.getKey();
            Class<?> frameClass = entry.getValue();
            Map<String, Schema> resolved = converters.readAll(frameClass);
            resolved.forEach(schemas::putIfAbsent);
            String schemaName = frameClass.getSimpleName();
            Schema<?> frameSchema = schemas.get(schemaName);
            if (frameSchema == null) {
                frameSchema = new Schema<>().types(Set.of("object"));
                schemas.put(schemaName, frameSchema);
            } else if ((frameSchema.getTypes() == null || frameSchema.getTypes().isEmpty())
                    && frameSchema.getType() == null) {
                frameSchema.types(Set.of("object"));
            }
            Schema<String> typeProp = new Schema<String>().types(Set.of("string"))._enum(List.of(typeName));
            frameSchema.addProperty("type", typeProp);
            applyClassNullability(frameSchema, frameClass);
            addRequired(frameSchema, "type");
            String ref = "#/components/schemas/" + schemaName;
            oneOfRefs.add(new Schema<>().$ref(ref));
            mapping.put(typeName, ref);
        }
        // 原因: openapi-typescript@7.13.0 依赖显式 discriminator.mapping 才能保留字面量 type 判别字段
        Schema<?> unionSchema = new Schema<>()
                .oneOf(oneOfRefs)
                .discriminator(new Discriminator().propertyName("type").mapping(mapping));
        schemas.put(unionName, unionSchema);
    }

    private static void applyJSpecifyNullabilityToDomainSchemas(Map<String, Schema> schemas) {
        Map<String, Class<?>> domainClasses = scanDomainClasses();
        for (Map.Entry<String, Schema> entry : schemas.entrySet()) {
            String schemaName = entry.getKey();
            Schema<?> schema = entry.getValue();
            if (schemaName.startsWith("OptionalResult")) {
                addRequired(schema, "code");
                addRequired(schema, "msg");
                removeRequired(schema, "data");
                continue;
            }
            if (schemaName.startsWith("Result")) {
                addRequired(schema, "code");
                addRequired(schema, "msg");
                addRequired(schema, "data");
                continue;
            }
            if ("EmptyResult".equals(schemaName)) {
                addRequired(schema, "code");
                addRequired(schema, "msg");
                continue;
            }
            if (schemaName.startsWith("PageResult")) {
                for (String key : List.of("records", "total", "current", "size", "pages")) {
                    addRequired(schema, key);
                }
                continue;
            }
            Class<?> cls = domainClasses.get(schemaName);
            if (cls != null) {
                applyClassNullability(schema, cls);
            }
        }
    }

    private static void applyClassNullability(Schema<?> schema, Class<?> cls) {
        Map<String, Schema> props = schema.getProperties();
        if (props == null || props.isEmpty()) {
            return;
        }
        if (cls.isRecord()) {
            for (RecordComponent rc : cls.getRecordComponents()) {
                String name = rc.getName();
                if (!props.containsKey(name)) {
                    continue;
                }
                boolean nullable = rc.getAnnotatedType().isAnnotationPresent(Nullable.class)
                        || rc.isAnnotationPresent(Nullable.class);
                updatePropertyNullability(schema, props.get(name), name, nullable, false);
            }
            return;
        }
        for (Class<?> cur = cls; cur != null && cur != Object.class; cur = cur.getSuperclass()) {
            for (Field field : cur.getDeclaredFields()) {
                if (props.containsKey(field.getName())) {
                    applyFieldNullability(schema, props.get(field.getName()), field);
                }
            }
        }
    }

    private static void applyFieldNullability(Schema<?> schema, Schema<?> prop, Field field) {
        io.swagger.v3.oas.annotations.media.Schema ann =
                field.getAnnotation(io.swagger.v3.oas.annotations.media.Schema.class);
        boolean schemaNullable = ann != null && ann.nullable();
        boolean requiredByValidation = field.isAnnotationPresent(NotNull.class)
                || field.isAnnotationPresent(NotBlank.class)
                || field.isAnnotationPresent(NotEmpty.class);
        boolean nullable = !requiredByValidation && (field.getAnnotatedType().isAnnotationPresent(Nullable.class)
                || field.isAnnotationPresent(Nullable.class)
                || schemaNullable);
        updatePropertyNullability(schema, prop, field.getName(), nullable, schemaNullable);
    }

    private static void updatePropertyNullability(Schema<?> parent, Schema<?> prop, String propName,
                                                boolean nullable, boolean schemaNullable) {
        if (nullable) {
            removeRequired(parent, propName);
        } else {
            addRequired(parent, propName);
        }
        if (schemaNullable) {
            ensureOpenApi31NullableType(prop);
        }
    }

    private static void ensureOpenApi31NullableType(Schema<?> prop) {
        Set<String> types = new LinkedHashSet<>();
        if (prop.getTypes() != null && !prop.getTypes().isEmpty()) {
            types.addAll(prop.getTypes());
        } else if (prop.getType() != null) {
            types.add(prop.getType());
            prop.setType(null);
        }
        if (!types.isEmpty()) {
            types.add("null");
            prop.setTypes(types);
        }
    }

    private static Map<String, Class<?>> scanDomainClasses() {
        PathMatchingResourcePatternResolver resolver = new PathMatchingResourcePatternResolver();
        SimpleMetadataReaderFactory readerFactory = new SimpleMetadataReaderFactory(resolver);
        Map<String, Class<?>> result = new LinkedHashMap<>();
        for (String pattern : List.of(
                "classpath*:com/yuzhua/vo/**/*.class",
                "classpath*:com/yuzhua/dto/**/*.class",
                "classpath*:com/yuzhua/controller/common/DemoController$Session.class",
                "classpath*:com/yuzhua/service/ClinicalGrantService$Grant.class",
                "classpath*:com/yuzhua/consult/ws/**/*.class")) {
            try {
                for (Resource resource : resolver.getResources(pattern)) {
                    String className = readerFactory.getMetadataReader(resource).getClassMetadata().getClassName();
                    Class<?> cls = Class.forName(className);
                    if (!cls.isInterface() && !cls.isEnum()) {
                        result.put(cls.getSimpleName(), cls);
                    }
                }
            } catch (Exception e) {
                throw new IllegalStateException("无法加载 OpenAPI 契约模型：" + pattern, e);
            }
        }
        return result;
    }

    private static boolean hasNullableAnnotation(Annotation @Nullable [] annotations) {
        if (annotations == null) {
            return false;
        }
        for (Annotation a : annotations) {
            if (a instanceof Nullable) {
                return true;
            }
            if (a instanceof io.swagger.v3.oas.annotations.media.Schema s && s.nullable()) {
                return true;
            }
        }
        return false;
    }

    private static void addRequired(Schema<?> schema, String name) {
        List<String> req = schema.getRequired();
        if (req == null || !req.contains(name)) {
            schema.addRequiredItem(name);
        }
    }

    private static void removeRequired(Schema<?> schema, String name) {
        List<String> req = schema.getRequired();
        if (req == null || !req.contains(name)) {
            return;
        }
        List<String> updated = new ArrayList<>(req);
        updated.remove(name);
        schema.setRequired(updated.isEmpty() ? null : updated);
    }

    private static Schema<?> buildCodedEnumSchema(Class<?> enumClass) {
        Object[] constants = enumClass.getEnumConstants();
        boolean integerCode = constants != null && constants.length > 0
                && ((CodedEnum<?>) constants[0]).code() instanceof Integer;
        Schema<Object> schema = new Schema<>();
        if (integerCode) {
            schema.types(Set.of("integer")).format("int32");
        } else {
            schema.types(Set.of("string"));
        }
        if (constants != null) {
            for (Object c : constants) {
                schema.addEnumItemObject(((CodedEnum<?>) c).code());
            }
        }
        return schema;
    }

    private static final class CodedEnumModelConverter implements ModelConverter {

        @Override
        public boolean isOpenapi31() {
            return true;
        }

        @Override
        public @Nullable Schema resolve(AnnotatedType type, ModelConverterContext context,
                                        Iterator<ModelConverter> chain) {
            Class<?> raw = extractRawClass(type.getType());
            if (raw != null && raw.isEnum() && CodedEnum.class.isAssignableFrom(raw)) {
                Schema<?> enumSchema = buildCodedEnumSchema(raw);
                context.defineModel(raw.getSimpleName(), enumSchema, type, null);
                if (type.isResolveAsRef() || type.isSchemaProperty()) {
                    return new Schema<>().$ref("#/components/schemas/" + raw.getSimpleName());
                }
                return enumSchema;
            }
            return chain.hasNext() ? chain.next().resolve(type, context, chain) : null;
        }

        private static @Nullable Class<?> extractRawClass(@Nullable Type type) {
            if (type instanceof Class<?> c) {
                return c;
            }
            if (type instanceof JavaType jt) {
                return jt.getRawClass();
            }
            return null;
        }
    }
}
