package com.yuzhua.it;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.yuzhua.props.AppProperties;
import com.yuzhua.domain.enums.TokenType;
import com.yuzhua.domain.enums.UserRole;
import com.yuzhua.dto.AppointmentForm;
import com.yuzhua.security.LoginUser;
import com.yuzhua.task.AppointmentSweepTask;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.support.EncodedResource;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.mysql.MySQLContainer;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "yuzhua.jwt.secret=it-integration-test-jwt-secret-0123456789abcdef",
        "spring.datasource.hikari.maximum-pool-size=50",
        "spring.datasource.hikari.connection-timeout=30000",
        "logging.level.com.yuzhua=WARN"
})
public abstract class MySqlITSupport {

    protected static final String SEED_PASSWORD = "123456";

    protected static final String SEED_PASSWORD_HASH =
            "$2a$10$0yzLXUNo8OV8t9fBdTlYFumqcM4IBAsInS.neeSzPwQvEtLKjvIGm";

    private static final String[] ALL_TABLES = {
            "appointment_action_log", "payment_order", "refund_order", "outbox_event", "mq_consumed_event",
            "dead_letter_event", "file_object", "clinical_access_log", "clinical_access_grant", "consult_referral",
            "appointment", "consult_message", "consult_session", "medical_record",
            "doctor_review", "notice", "doctor_schedule", "doctor",
            "admin_user", "sys_user", "pet", "department", "scheduler_lease"
    };

    protected static final long IT_USER_ID = 9001L;
    protected static final long IT_DOCTOR_ID = 9001L;
    protected static final long IT_SCHEDULE_ID = 9001L;
    protected static final long FIRST_PET_ID = 90001L;

    private static final MySQLContainer MYSQL = new MySQLContainer("mysql:8.0")
            .withDatabaseName("yuzhua")
            .withUsername("test")
            .withPassword("test")
            .withUrlParam("serverTimezone", "Asia/Shanghai")
            .withUrlParam("forceConnectionTimeZoneToSession", "true")
            .withUrlParam("useSSL", "false")
            .withUrlParam("allowPublicKeyRetrieval", "true")
            .withUrlParam("rewriteBatchedStatements", "true");

    static {
        if (Boolean.parseBoolean(System.getProperty("it.mysql.tmpfs", "true"))) {
            MYSQL.withTmpFs(Map.of("/var/lib/mysql", "rw"));
        }
        MYSQL.start();
        Runtime.getRuntime().addShutdownHook(new Thread(MYSQL::stop, "it-mysql-shutdown"));
        loadSchema();
    }

    private static void loadSchema() {
        String rootUrl = "jdbc:mysql://" + MYSQL.getHost() + ":" + MYSQL.getMappedPort(3306)
                + "/?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=Asia/Shanghai";
        try (Connection conn = DriverManager.getConnection(rootUrl, "root", MYSQL.getPassword())) {
            ScriptUtils.executeSqlScript(conn, new EncodedResource(
                    new FileSystemResource("../sql/01_schema.sql"), StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    @DynamicPropertySource
    static void datasourceProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", MYSQL::getJdbcUrl);
        registry.add("spring.datasource.username", MYSQL::getUsername);
        registry.add("spring.datasource.password", MYSQL::getPassword);
    }

    @MockitoBean
    protected AppointmentSweepTask appointmentSweepTask;

    @Autowired
    protected MockMvc mockMvc;

    @Autowired
    protected JdbcTemplate jdbc;

    @Autowired
    protected ObjectMapper objectMapper;

    @Autowired
    protected AppProperties appProperties;

    @BeforeEach
    void resetDatabase() {
        jdbc.execute((ConnectionCallback<Void>) conn -> {
            try (Statement st = conn.createStatement()) {
                st.execute("SET FOREIGN_KEY_CHECKS = 0");
                try {
                    for (String table : ALL_TABLES) {
                        st.execute("DELETE FROM `" + table + "`");
                    }
                } finally {
                    st.execute("SET FOREIGN_KEY_CHECKS = 1");
                }
            }
            return null;
        });
        seedFixtures();
    }

    private void seedFixtures() {
        jdbc.update("INSERT INTO department (id, name, code, status) VALUES (?, ?, ?, 1)",
                9001L, "IT内科", "IT9001");

        jdbc.update("INSERT INTO doctor (id, name, department_id, consultation_fee, status) "
                        + "VALUES (?, ?, ?, ?, 1)",
                9001L, "IT医生", 9001L, new BigDecimal("80.00"));

        jdbc.update("INSERT INTO doctor_schedule (id, doctor_id, work_date, period, start_time, end_time, "
                        + "total_num, remain_num, last_queue_no, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)",
                9001L, 9001L, LocalDate.now().plusDays(1), 3,
                LocalTime.of(18, 0), LocalTime.of(21, 30), 20, 20, 0);

        jdbc.update("INSERT INTO sys_user (id, username, password, nickname, phone, status, token_version) "
                        + "VALUES (?, ?, ?, ?, ?, 1, 1)",
                9001L, "ituser", SEED_PASSWORD_HASH, "IT用户", "13900009001");

        jdbc.update("INSERT INTO admin_user (id, username, password, real_name, role, status, token_version) "
                        + "VALUES (?, ?, ?, ?, ?, 1, 1)",
                9001L, "itadmin", SEED_PASSWORD_HASH, "IT管理员", "ADMIN");

        seedDoctorAccount(IT_DOCTOR_ID);
        List<Object[]> pets = new ArrayList<>(100);
        for (int i = 1; i <= 100; i++) {
            pets.add(new Object[]{90000L + i, 9001L, "IT宠物" + i, "猫"});
        }
        jdbc.batchUpdate("INSERT INTO pet (id, user_id, name, species, deleted) VALUES (?, ?, ?, ?, 0)", pets);
    }


    protected void seedDoctorAccount(long doctorId) {
        jdbc.update("""
                INSERT INTO admin_user(username,password,real_name,role,doctor_id,clinic_id)
                SELECT CONCAT('staff',id),?,name,'DOCTOR',id,clinic_id FROM doctor WHERE id=?
                """, SEED_PASSWORD_HASH, doctorId);
    }

    protected static LoginUser clientUser() {
        return new LoginUser(9001L, "ituser", "IT用户", null, TokenType.CLIENT, UserRole.USER, null, 1, null);
    }

    protected AppointmentForm appointmentForm(long petId) {
        return appointmentForm(petId, IT_DOCTOR_ID, IT_SCHEDULE_ID, "IT 测试");
    }

    protected AppointmentForm appointmentForm(long petId, long doctorId, long scheduleId, String symptom) {
        return new AppointmentForm(petId, doctorId, scheduleId, symptom, null);
    }

    protected String loginToken(MockMvc mvc, String username) throws Exception {
        return tokenOf(mvc.perform(post("/client/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(loginBody(username)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andReturn());
    }

    protected String loginAdminToken(MockMvc mvc, String username) throws Exception {
        return tokenOf(mvc.perform(post("/admin/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(loginBody(username)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andReturn());
    }

    protected JsonNode createAppointment(MockMvc mvc, String token, long petId,
                                         long doctorId, long scheduleId, String symptom) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("petId", petId);
        body.put("doctorId", doctorId);
        body.put("scheduleId", scheduleId);
        body.put("symptom", symptom);
        MvcResult result = mvc.perform(post("/client/appointment")
                        .header(authHeaderName(), bearer(token))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(body)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andReturn();
        return responseJson(result);
    }

    protected JsonNode createAppointment(MockMvc mvc, String token, long petId,
                                         long doctorId, long scheduleId, String symptom,
                                         String idemKey) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("petId", petId);
        body.put("doctorId", doctorId);
        body.put("scheduleId", scheduleId);
        body.put("symptom", symptom);
        MockHttpServletRequestBuilder request = post("/client/appointment")
                .header(authHeaderName(), bearer(token))
                .contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsString(body));
        if (idemKey != null) {
            request.header("Idempotency-Key", idemKey);
        }
        MvcResult result = mvc.perform(request)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andReturn();
        return responseJson(result);
    }

    protected String authHeaderName() {
        return appProperties.getJwt().getHeader();
    }

    protected String bearer(String token) {
        return appProperties.getJwt().getPrefix() + token;
    }

    protected JsonNode responseJson(MvcResult result) throws Exception {
        return objectMapper.readTree(result.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    protected int queryInt(String sql, Object... args) {
        Integer value = jdbc.queryForObject(sql, Integer.class, args);
        if (value == null) {
            throw new IllegalStateException("查询无结果: " + sql);
        }
        return value;
    }

    protected String queryString(String sql, Object... args) {
        return jdbc.queryForObject(sql, String.class, args);
    }

    protected LocalDateTime queryDateTime(String sql, Object... args) {
        return jdbc.queryForObject(sql, LocalDateTime.class, args);
    }

    private String loginBody(String username) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("username", username);
        body.put("password", SEED_PASSWORD);
        return objectMapper.writeValueAsString(body);
    }

    private String tokenOf(MvcResult result) throws Exception {
        String token = responseJson(result).path("data").path("token").asString();
        if (token == null || token.isBlank()) {
            throw new AssertionError("登录响应里没有 data.token: "
                    + result.getResponse().getContentAsString(StandardCharsets.UTF_8));
        }
        return token;
    }
}
