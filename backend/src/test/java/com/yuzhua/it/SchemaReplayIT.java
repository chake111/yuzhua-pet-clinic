package com.yuzhua.it;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.support.EncodedResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.testcontainers.mysql.MySQLContainer;

import java.nio.charset.StandardCharsets;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class SchemaReplayIT {

    @Test
    void schemaAndSeedReplayWithConsistentCapacityAndLogicalReferences() throws Exception {
        try (var mysql = new MySQLContainer("mysql:8.0").withDatabaseName("bootstrap")) {
            if (Boolean.parseBoolean(System.getProperty("it.mysql.tmpfs", "true"))) {
                mysql.withTmpFs(Map.of("/var/lib/mysql", "rw"));
            }
            mysql.start();
            try (var connection = DriverManager.getConnection(mysql.getJdbcUrl(), "root", mysql.getPassword());
                 var statement = connection.createStatement()) {
                for (int pass = 0; pass < 2; pass++) {
                    for (String name : List.of("01_schema.sql", "02_data.sql")) {
                        ScriptUtils.executeSqlScript(connection, new EncodedResource(
                                new FileSystemResource("../sql/" + name), StandardCharsets.UTF_8));
                    }
                    assertThat(count(statement, "SELECT COUNT(*) FROM appointment")).isPositive();
                    assertThat(count(statement, """
                            SELECT COUNT(*) FROM information_schema.referential_constraints
                            WHERE constraint_schema='yuzhua'
                            """)).isZero();
                    assertThat(count(statement, """
                            SELECT COUNT(*) FROM doctor_schedule s
                            WHERE remain_num < 0 OR remain_num > total_num OR
                              remain_num + (SELECT COUNT(*) FROM appointment a
                                WHERE a.schedule_id=s.id AND a.deleted=0 AND a.status <> 3) <> total_num
                            """)).isZero();
                    assertThat(count(statement, """
                            SELECT COUNT(*) FROM admin_user u LEFT JOIN doctor d ON d.id=u.doctor_id
                            WHERE u.role='DOCTOR' AND d.id IS NULL
                            """)).isZero();
                }
            }
        }
    }

    private static int count(Statement statement, String sql) throws Exception {
        try (var rows = statement.executeQuery(sql)) {
            assertThat(rows.next()).isTrue();
            return rows.getInt(1);
        }
    }
}
