package com.yuzhua.arch;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.baomidou.mybatisplus.extension.repository.AbstractRepository;
import com.baomidou.mybatisplus.extension.repository.IRepository;
import com.baomidou.mybatisplus.spring.repository.CrudRepository;
import com.baomidou.mybatisplus.spring.service.IService;
import com.baomidou.mybatisplus.spring.service.impl.ServiceImpl;
import com.tngtech.archunit.base.DescribedPredicate;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaField;
import com.tngtech.archunit.core.domain.JavaMethod;
import com.tngtech.archunit.core.domain.JavaMethodCall;
import com.tngtech.archunit.core.domain.JavaModifier;
import com.tngtech.archunit.core.domain.JavaParameter;
import com.tngtech.archunit.core.domain.JavaParameterizedType;
import com.tngtech.archunit.core.domain.JavaType;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;
import com.yuzhua.common.ApiResult;
import com.yuzhua.fixturea.CycleA;
import com.yuzhua.fixtureb.CycleB;
import com.yuzhua.security.PublicEndpoint;
import com.yuzhua.security.RequireRole;
import com.yuzhua.task.SchedulerLease;
import com.yuzhua.vo.fixtures.EntityLeak;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import org.jspecify.annotations.NullMarked;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.BeanUtils;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.methods;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@Tag("meta")
class ArchitectureRulesTest {

    private static final JavaClasses PROD_CLASSES = new ClassFileImporter()
            .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
            .importPackages("com.yuzhua");

    private static final JavaClasses ARCH02_CLASSES = new ClassFileImporter()
            .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
            .importPackages(
                    "com.yuzhua",
                    "com.baomidou.mybatisplus.spring.service",
                    "com.baomidou.mybatisplus.spring.repository",
                    "com.baomidou.mybatisplus.extension.repository");

    @Test
    void arch01_layersAreStrictlyIsolated() {
        ArchRule noEntityLeak = noClasses().that()
                .resideInAnyPackage("com.yuzhua.controller..", "com.yuzhua.vo..", "com.yuzhua.dto..")
                .should().dependOnClassesThat().resideInAPackage("com.yuzhua.entity..");
        ArchRule noControllerMapperAccess = noClasses().that()
                .resideInAPackage("com.yuzhua.controller..")
                .should().dependOnClassesThat().resideInAPackage("com.yuzhua.mapper..");
        ArchRule noReverseModelDeps = noClasses().that()
                .resideInAnyPackage("com.yuzhua.vo..", "com.yuzhua.dto..")
                .should().dependOnClassesThat()
                .resideInAnyPackage("com.yuzhua.service..", "com.yuzhua.mapper..", "com.yuzhua.controller..");
        for (ArchRule rule : java.util.List.of(noEntityLeak, noControllerMapperAccess, noReverseModelDeps)) {
            rule.check(PROD_CLASSES);
        }
        assertThrows(AssertionError.class, () -> noEntityLeak.check(new ClassFileImporter().importClasses(EntityLeak.class)));
    }

    @Test
    void arch03_noBeanUtilsCopyPropertiesAnywhere() {
        ArchRule rule = classes().that().resideInAPackage("com.yuzhua..")
                .should(notCallBeanUtilsCopyProperties());
        rule.check(PROD_CLASSES);

        JavaClasses fixture = new ClassFileImporter().importClasses(BeanUtilsLeakFixture.class);
        assertThrows(AssertionError.class, () -> rule.check(fixture));
    }

    @Test
    void arch04_publicContractsAndWsFramesDisallowRawMapAndObject() {
        ArchRule rule = classes().that().resideInAnyPackage(
                        "com.yuzhua.controller..",
                        "com.yuzhua.vo..",
                        "com.yuzhua.dto..",
                        "com.yuzhua.websocket..",
                        "com.yuzhua.consult.ws..",
                        "com.yuzhua.service..")
                .should(notExposeRawMapOrObjectInContracts());
        rule.check(PROD_CLASSES);

        JavaClasses fixture = new ClassFileImporter().importClasses(RawMapContractFixture.class);
        assertThrows(AssertionError.class, () -> rule.check(fixture));
    }

    @Test
    void arch05_everyRequestBodyHasValidOrValidated() {
        ArchRule rule = arch05Rule();
        rule.check(PROD_CLASSES);

        JavaClasses fixture = new ClassFileImporter().importClasses(MissingValidRequestBodyControllerFixture.class);
        assertThrows(AssertionError.class, () -> rule.check(fixture));
    }

    @Test
    void arch02_controllersAndCrossServiceCallsDoNotUseGenericCrud() {
        ArchRule rule = arch02Rule("com.yuzhua.controller..", "com.yuzhua.service..");
        rule.check(ARCH02_CLASSES);
    }

    @Test
    void arch02_negativeFixtureDetectsGenericCrudLeak() {
        JavaClasses controllerFixture = new ClassFileImporter().importClasses(
                IRepository.class,
                AbstractRepository.class,
                CrudRepository.class,
                IService.class,
                ServiceImpl.class,
                BadControllerFixture.class,
                SampleServiceFixture.class,
                SampleMapperFixture.class,
                SampleEntityFixture.class);
        assertThrows(AssertionError.class, () ->
                arch02Rule("com.yuzhua.arch..").check(controllerFixture));

        JavaClasses crossServiceFixture = new ClassFileImporter().importClasses(
                IRepository.class,
                AbstractRepository.class,
                CrudRepository.class,
                IService.class,
                ServiceImpl.class,
                CrossServiceFixture.class,
                SampleServiceFixture.class,
                SampleMapperFixture.class,
                SampleEntityFixture.class);
        assertThrows(AssertionError.class, () ->
                arch02Rule("com.yuzhua.arch..").check(crossServiceFixture));
    }

    @Test
    void arch07_topLevelPackagesAreFreeOfCycles() {
        ArchRule rule = slices().matching("com.yuzhua.(*)..").should().beFreeOfCycles();
        rule.check(PROD_CLASSES);
        JavaClasses fixture = new ClassFileImporter().importClasses(CycleA.class, CycleB.class);
        assertThrows(AssertionError.class, () -> rule.check(fixture));
    }

    @Test
    void arch08_scheduledTasksAndControllersFollowPlacementAndLeaseRules() {
        ArchRule scheduledRule = classes().that().containAnyMethodsThat(annotatedWithScheduled())
                .should().resideInAPackage("com.yuzhua.task..")
                .andShould().dependOnClassesThat().areAssignableTo(SchedulerLease.class);
        ArchRule controllerRule = classes().that().areAnnotatedWith(RestController.class)
                .should().resideInAPackage("com.yuzhua.controller..");
        ArchRule apiResultRule = methods().that().areDeclaredInClassesThat().areAnnotatedWith(RestController.class)
                .and(annotatedAsRequestHandler())
                .should().haveRawReturnType(JavaClass.Predicates.assignableTo(ApiResult.class));
        for (ArchRule rule : List.of(scheduledRule, controllerRule, apiResultRule)) {
            rule.check(PROD_CLASSES);
        }
        JavaClasses fixture = new ClassFileImporter().importClasses(
                UnleasedTaskFixture.class, IllegalAllowMutationControllerFixture.class);
        for (ArchRule rule : List.of(scheduledRule, controllerRule, apiResultRule)) {
            assertThrows(AssertionError.class, () -> rule.check(fixture));
        }
    }

    @Test
    void arch09_everyProductionPackageHasNullMarkedPackageInfo() {
        requireNullMarkedPackages(PROD_CLASSES);
        assertThrows(AssertionError.class, () ->
                requireNullMarkedPackages(new ClassFileImporter().importClasses(CycleA.class)));
    }

    private static void requireNullMarkedPackages(JavaClasses classes) {
        Set<String> packages = new TreeSet<>();
        for (JavaClass clazz : classes) {
            if (!"package-info".equals(clazz.getSimpleName())) {
                packages.add(clazz.getPackageName());
            }
        }
        assertTrue(!packages.isEmpty(), "expected production packages");
        for (String pkg : packages) {
            Class<?> pkgInfo = assertDoesNotThrow(() -> Class.forName(pkg + ".package-info"),
                    "missing package-info: " + pkg);
            assertTrue(pkgInfo.isAnnotationPresent(NullMarked.class),
                    "package missing @NullMarked package-info: " + pkg);
        }
    }

    @Test
    void arch10_everyRestControllerMappingHasOperationAnnotation() {
        ArchRule rule = methods().that().areDeclaredInClassesThat().areAnnotatedWith(RestController.class)
                .and(annotatedAsRequestHandler())
                .should().beAnnotatedWith(Operation.class);
        rule.check(PROD_CLASSES);
        assertThrows(AssertionError.class, () -> rule.check(new ClassFileImporter()
                .importClasses(IllegalAllowMutationControllerFixture.class)));
    }

    static class UnleasedTaskFixture {
        @Scheduled(fixedDelay = 1000)
        public void run() {
        }
    }

    @Test
    void arch06_adminEndpointsDeclareRoleOrPublicAndAllowMutationIsRestricted() {
        arch06AdminRoleRule().check(PROD_CLASSES);
        arch06PublicMutationRule().check(PROD_CLASSES);
    }

    @Test
    void arch06_negativeFixturesDetectMissingRoleAndIllegalAllowMutation() {
        JavaClasses missingRoleFixture = new ClassFileImporter().importClasses(
                MissingRoleAdminControllerFixture.class);
        assertThrows(AssertionError.class, () ->
                arch06AdminRoleRule().check(missingRoleFixture));

        JavaClasses illegalMutationFixture = new ClassFileImporter().importClasses(
                IllegalAllowMutationControllerFixture.class);
        assertThrows(AssertionError.class, () ->
                arch06PublicMutationRule().check(illegalMutationFixture));
        JavaClasses publicWriteFixture = new ClassFileImporter().importClasses(PublicReadWriteControllerFixture.class);
        assertThrows(AssertionError.class, () -> arch06PublicMutationRule().check(publicWriteFixture));
    }

    private static ArchRule arch06AdminRoleRule() {
        return classes().that().areAnnotatedWith(RestController.class)
                .and().resideInAPackage("..controller.admin..")
                .or().areAssignableTo(MissingRoleAdminControllerFixture.class)
                .should(haveRoleOrPublicOnAllHandlers());
    }

    private static ArchRule arch06PublicMutationRule() {
        return methods().that().areDeclaredInClassesThat().areAnnotatedWith(RestController.class)
                .and(annotatedAsRequestHandler())
                .should(onlyAllowPublicMutationOnAuthEndpoints());
    }

    private static ArchCondition<JavaClass> haveRoleOrPublicOnAllHandlers() {
        return new ArchCondition<>("declare @RequireRole or @PublicEndpoint on every admin handler") {
            @Override
            public void check(JavaClass controller, ConditionEvents events) {
                boolean classProtected = controller.isAnnotatedWith(RequireRole.class)
                        || controller.isAnnotatedWith(PublicEndpoint.class);
                for (JavaMethod method : controller.getMethods()) {
                    if (!isRequestHandler(method)) {
                        continue;
                    }
                    boolean methodProtected = method.isAnnotatedWith(RequireRole.class)
                            || method.isAnnotatedWith(PublicEndpoint.class);
                    if (!classProtected && !methodProtected) {
                        events.add(SimpleConditionEvent.violated(method,
                                method.getFullName() + " missing @RequireRole or @PublicEndpoint"));
                    }
                }
            }
        };
    }

    private static ArchCondition<JavaMethod> onlyAllowPublicMutationOnAuthEndpoints() {
        Set<String> allowed = Set.of(
                "com.yuzhua.controller.client.AuthController.register",
                "com.yuzhua.controller.client.AuthController.login",
                "com.yuzhua.controller.admin.AdminAuthController.login",
                "com.yuzhua.controller.common.DemoController.workspace",
                "com.yuzhua.controller.common.DemoController.session",
                "com.yuzhua.controller.common.DemoController.reset",
                "com.yuzhua.controller.PaymentCallbackController.callback");
        return new ArchCondition<>("limit public writes to account entry, isolated demo sessions and verified callbacks") {
            @Override
            public void check(JavaMethod method, ConditionEvents events) {
                if (!method.isAnnotatedWith(PublicEndpoint.class)
                        && !method.getOwner().isAnnotatedWith(PublicEndpoint.class)) {
                    return;
                }
                PublicEndpoint endpoint = method.isAnnotatedWith(PublicEndpoint.class)
                        ? method.getAnnotationOfType(PublicEndpoint.class)
                        : method.getOwner().getAnnotationOfType(PublicEndpoint.class);
                if (endpoint.allowMutation()) {
                    String key = method.getOwner().getName() + "." + method.getName();
                    if (!allowed.contains(key)) {
                        events.add(SimpleConditionEvent.violated(method,
                                "unexpected @PublicEndpoint(allowMutation=true) on " + key));
                    }
                } else if (!method.isAnnotatedWith(GetMapping.class)) {
                    events.add(SimpleConditionEvent.violated(method,
                            "@PublicEndpoint without allowMutation requires @GetMapping: " + method.getFullName()));
                }
            }
        };
    }

    private static ArchRule arch02Rule(String... callerPackages) {
        return classes().that().resideInAnyPackage(callerPackages)
                .should(notCallGenericServiceCrud());
    }

    private static ArchCondition<JavaClass> notCallGenericServiceCrud() {
        return new ArchCondition<>("not invoke IService or ServiceImpl generic CRUD methods") {
            @Override
            public void check(JavaClass caller, ConditionEvents events) {
                for (JavaMethodCall call : caller.getMethodCallsFromSelf()) {
                    JavaClass receiver = call.getTarget().getOwner();
                    if (!receiver.isAssignableTo(IService.class)) {
                        continue;
                    }
                    // 原因: Service 自身（含内部类）调用父类模板方法属于正常用法，仅拦截跨类直调
                    if (!caller.isAnnotatedWith(RestController.class)
                            && !caller.getPackageName().startsWith("com.yuzhua.controller")
                            && isSameOrEnclosedBy(caller, receiver)) {
                        continue;
                    }
                    boolean declaredOnMyBatis = call.getTarget().resolveMember()
                            .map(member -> isMyBatisServiceBase(member.getOwner()))
                            .orElseGet(() -> isMyBatisServiceBase(receiver));
                    if (declaredOnMyBatis) {
                        events.add(SimpleConditionEvent.violated(call, call.getDescription()));
                    }
                }
            }
        };
    }

    private static boolean isMyBatisServiceBase(JavaClass owner) {
        return owner.getPackageName().startsWith("com.baomidou.mybatisplus.");
    }

    private static boolean isSameOrEnclosedBy(JavaClass caller, JavaClass receiver) {
        if (caller.equals(receiver)) {
            return true;
        }
        return caller.getEnclosingClass()
                .map(enclosing -> isSameOrEnclosedBy(enclosing, receiver))
                .orElse(false);
    }

    private static DescribedPredicate<JavaMethod> annotatedWithScheduled() {
        return new DescribedPredicate<>("annotated with @Scheduled") {
            @Override
            public boolean test(JavaMethod method) {
                return method.isAnnotatedWith(Scheduled.class);
            }
        };
    }

    private static DescribedPredicate<JavaMethod> annotatedAsRequestHandler() {
        return new DescribedPredicate<>("annotated as Spring request handler") {
            @Override
            public boolean test(JavaMethod method) {
                return isRequestHandler(method);
            }
        };
    }

    private static boolean isRequestHandler(JavaMethod method) {
        return method.isAnnotatedWith(RequestMapping.class)
                || method.isMetaAnnotatedWith(RequestMapping.class);
    }

    static class SampleEntityFixture {
    }

    interface SampleMapperFixture extends BaseMapper<SampleEntityFixture> {
    }

    static class SampleServiceFixture extends ServiceImpl<SampleMapperFixture, SampleEntityFixture> {
    }

    @RestController
    static class BadControllerFixture {
        private final SampleServiceFixture service = new SampleServiceFixture();

        void trigger() {
            service.removeById(1L);
        }
    }

    static class CrossServiceFixture {
        private final SampleServiceFixture service = new SampleServiceFixture();

        void trigger() {
            service.getById(1L);
        }
    }

    @RestController
    static class MissingRoleAdminControllerFixture {
        @GetMapping("/admin/fixture")
        public String ping() {
            return "ok";
        }
    }

    private static ArchRule arch05Rule() {
        return methods().that().areDeclaredInClassesThat().areAnnotatedWith(RestController.class)
                .and(annotatedAsRequestHandler())
                .should(validateEveryRequestBodyParameter());
    }

    private static ArchCondition<JavaMethod> validateEveryRequestBodyParameter() {
        return new ArchCondition<>("annotate every @RequestBody parameter with @Valid or @Validated") {
            @Override
            public void check(JavaMethod method, ConditionEvents events) {
                for (JavaParameter param : method.getParameters()) {
                    if (param.isAnnotatedWith(RequestBody.class)
                            && !param.isAnnotatedWith(Valid.class)
                            && !param.isAnnotatedWith(Validated.class)) {
                        events.add(SimpleConditionEvent.violated(method,
                                method.getFullName() + " has @RequestBody parameter without @Valid/@Validated"));
                    }
                }
            }
        };
    }

    private static ArchCondition<JavaClass> notCallBeanUtilsCopyProperties() {
        return new ArchCondition<>("not invoke BeanUtils.copyProperties") {
            @Override
            public void check(JavaClass caller, ConditionEvents events) {
                for (JavaMethodCall call : caller.getMethodCallsFromSelf()) {
                    if (call.getTarget().getOwner().isEquivalentTo(BeanUtils.class)
                            && "copyProperties".equals(call.getTarget().getName())) {
                        events.add(SimpleConditionEvent.violated(call, call.getDescription()));
                    }
                }
            }
        };
    }

    @RestController
    static class IllegalAllowMutationControllerFixture {
        @PublicEndpoint(allowMutation = true)
        @PostMapping("/client/fixture")
        public String mutate() {
            return "ok";
        }
    }

    @RestController
    @PublicEndpoint
    static class PublicReadWriteControllerFixture {
        @PostMapping("/client/fixture")
        public String mutate() {
            return "ok";
        }
    }

    @RestController
    static class MissingValidRequestBodyControllerFixture {
        @PostMapping("/admin/fixture/unvalidated")
        public String submit(@RequestBody String body) {
            return body;
        }
    }

    private static ArchCondition<JavaClass> notExposeRawMapOrObjectInContracts() {
        Set<String> frameworkMethods = Set.of("equals", "hashCode", "toString", "compareTo");
        return new ArchCondition<>("not expose raw Map or Object in public contracts or frames") {
            @Override
            public void check(JavaClass clazz, ConditionEvents events) {
                if (!clazz.getModifiers().contains(JavaModifier.PUBLIC)) {
                    return;
                }
                if (clazz.getPackageName().startsWith("com.yuzhua.vo")
                        || clazz.getPackageName().startsWith("com.yuzhua.dto")
                        || clazz.getPackageName().startsWith("com.yuzhua.consult.ws")) {
                    for (JavaField field : clazz.getFields()) {
                        if (containsRawMapOrObject(field.getType())) {
                            events.add(SimpleConditionEvent.violated(field,
                                    field.getFullName() + " exposes Map or Object"));
                        }
                    }
                }
                for (JavaMethod method : clazz.getMethods()) {
                    if (!method.getModifiers().contains(JavaModifier.PUBLIC)
                            || method.getModifiers().contains(JavaModifier.BRIDGE)
                            || method.getModifiers().contains(JavaModifier.SYNTHETIC)
                            || frameworkMethods.contains(method.getName())) {
                        continue;
                    }
                    if (containsRawMapOrObject(method.getReturnType())) {
                        events.add(SimpleConditionEvent.violated(method,
                                method.getFullName() + " return type exposes Map or Object"));
                    }
                    for (JavaParameter param : method.getParameters()) {
                        if (containsRawMapOrObject(param.getType())) {
                            events.add(SimpleConditionEvent.violated(method,
                                    method.getFullName() + " parameter exposes Map or Object"));
                        }
                    }
                }
            }
        };
    }

    private static boolean containsRawMapOrObject(JavaType type) {
        JavaClass raw = type.toErasure();
        if (raw.isEquivalentTo(Map.class) || raw.isEquivalentTo(Object.class)) {
            return true;
        }
        if (type instanceof JavaParameterizedType pt) {
            for (JavaType arg : pt.getActualTypeArguments()) {
                if (containsRawMapOrObject(arg)) {
                    return true;
                }
            }
        }
        return false;
    }

    static class BeanUtilsLeakFixture {
        void copy(Object src, Object dst) {
            BeanUtils.copyProperties(src, dst);
        }
    }

    @RestController
    static class RawMapContractFixture {
        @GetMapping("/admin/fixture/raw-map")
        public Map<String, Object> raw() {
            return Map.of();
        }
    }
}
