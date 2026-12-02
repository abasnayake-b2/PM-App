package com.nexuspm.shared.bootstrap;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.BeansException;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.Statement;

/**
 * Ensures leave_type and employee_leave.leave_type_id exist before Hibernate schema validation.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
@Slf4j
public class LeaveTypeSchemaMigrator implements BeanPostProcessor {

    private volatile boolean migrated;

    @Override
    public Object postProcessAfterInitialization(Object bean, String beanName) throws BeansException {
        if (migrated || !(bean instanceof DataSource dataSource)) {
            return bean;
        }
        if (!beanName.toLowerCase().contains("datasource")) {
            return bean;
        }
        migrated = true;
        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            if (!tableExists(statement, "leave_type")) {
                log.info("Creating leave_type table (pre-JPA)");
                statement.execute("""
                        CREATE TABLE leave_type (
                            id          CHAR(36)     NOT NULL PRIMARY KEY,
                            name        VARCHAR(150) NOT NULL,
                            sort_order  INT          NOT NULL DEFAULT 0,
                            created_by  CHAR(36)     NULL,
                            updated_by  CHAR(36)     NULL,
                            created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
                            updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                            UNIQUE KEY uk_leave_type_name (name)
                        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                        """);
            }
            if (tableExists(statement, "employee_leave") && !columnExists(statement, "employee_leave", "leave_type_id")) {
                log.info("Adding employee_leave.leave_type_id (pre-JPA)");
                statement.execute("ALTER TABLE employee_leave ADD COLUMN leave_type_id CHAR(36) NULL");
            }
            if (tableExists(statement, "employee_leave")
                    && columnExists(statement, "employee_leave", "leave_type_id")
                    && !constraintExists(statement, "fk_employee_leave_type")) {
                log.info("Adding fk_employee_leave_type (pre-JPA)");
                statement.execute("""
                        ALTER TABLE employee_leave
                        ADD CONSTRAINT fk_employee_leave_type
                        FOREIGN KEY (leave_type_id) REFERENCES leave_type(id) ON DELETE SET NULL
                        """);
            }
            seedMissing(statement, "b2000004-0000-0000-0000-000000000001", "Annual", 1);
            seedMissing(statement, "b2000004-0000-0000-0000-000000000002", "Casual", 2);
            seedMissing(statement, "b2000004-0000-0000-0000-000000000003", "Sick", 3);
            seedMissing(statement, "b2000004-0000-0000-0000-000000000004", "Lieu Leave", 4);
        } catch (Exception e) {
            migrated = false;
            throw new IllegalStateException("Failed to ensure leave_type table", e);
        }
        return bean;
    }

    private static void seedMissing(Statement statement, String id, String name, int sortOrder) throws Exception {
        try (ResultSet rs = statement.executeQuery(
                "SELECT COUNT(*) FROM leave_type WHERE name = '" + name.replace("'", "''") + "'")) {
            rs.next();
            if (rs.getInt(1) > 0) {
                return;
            }
        }
        log.info("Seeding leave type {}", name);
        statement.execute(
                "INSERT INTO leave_type (id, name, sort_order) VALUES ('"
                        + id + "', '" + name.replace("'", "''") + "', " + sortOrder + ")");
    }

    private static boolean tableExists(Statement statement, String table) throws Exception {
        try (ResultSet rs = statement.executeQuery("""
                SELECT COUNT(*) FROM information_schema.tables
                WHERE table_schema = DATABASE() AND table_name = '%s'
                """.formatted(table))) {
            rs.next();
            return rs.getInt(1) > 0;
        }
    }

    private static boolean columnExists(Statement statement, String table, String column) throws Exception {
        try (ResultSet rs = statement.executeQuery("""
                SELECT COUNT(*) FROM information_schema.columns
                WHERE table_schema = DATABASE() AND table_name = '%s' AND column_name = '%s'
                """.formatted(table, column))) {
            rs.next();
            return rs.getInt(1) > 0;
        }
    }

    private static boolean constraintExists(Statement statement, String name) throws Exception {
        try (ResultSet rs = statement.executeQuery("""
                SELECT COUNT(*) FROM information_schema.table_constraints
                WHERE table_schema = DATABASE() AND constraint_name = '%s'
                """.formatted(name))) {
            rs.next();
            return rs.getInt(1) > 0;
        }
    }
}
