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
 * Creates the project category lookup and seeds BMS and AMS before Hibernate schema validation.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
@Slf4j
public class ProjectCategorySchemaMigrator implements BeanPostProcessor {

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
            ensureTable(statement);
            seedMissing(statement, "b2000003-0000-0000-0000-000000000001", "BMS", 1);
            seedMissing(statement, "b2000003-0000-0000-0000-000000000002", "AMS", 2);
            addNullableFk(statement, "project", "project_category_id", "fk_project_category", "project_category");
            addNullableFk(
                    statement, "employee", "project_category_id", "fk_employee_project_category", "project_category");
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to prepare project category reference table", ex);
        }
        return bean;
    }

    private static void ensureTable(Statement statement) throws Exception {
        try (ResultSet rs = statement.executeQuery(
                """
                SELECT COUNT(*) FROM information_schema.tables
                WHERE table_schema = DATABASE() AND table_name = 'project_category'
                """)) {
            rs.next();
            if (rs.getInt(1) > 0) {
                return;
            }
        }
        log.info("Creating project_category table (pre-JPA)");
        statement.execute(
                """
                CREATE TABLE project_category (
                    id          CHAR(36)     NOT NULL PRIMARY KEY,
                    name        VARCHAR(150) NOT NULL UNIQUE,
                    sort_order  INT          NOT NULL DEFAULT 0,
                    created_by  CHAR(36)     NULL,
                    updated_by  CHAR(36)     NULL,
                    created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """);
    }

    private static void seedMissing(Statement statement, String id, String name, int sortOrder) throws Exception {
        try (ResultSet rs = statement.executeQuery(
                "SELECT COUNT(*) FROM project_category WHERE name = '" + name.replace("'", "''") + "'")) {
            rs.next();
            if (rs.getInt(1) > 0) {
                return;
            }
        }
        log.info("Seeding project category {}", name);
        statement.execute(
                "INSERT INTO project_category (id, name, sort_order) VALUES ('"
                        + id + "', '" + name.replace("'", "''") + "', " + sortOrder + ")");
    }

    private static void addNullableFk(
            Statement statement, String table, String column, String constraint, String referencedTable)
            throws Exception {
        try (ResultSet rs = statement.executeQuery(
                """
                SELECT COUNT(*) FROM information_schema.columns
                WHERE table_schema = DATABASE()
                  AND table_name = '%s'
                  AND column_name = '%s'
                """.formatted(table, column))) {
            rs.next();
            if (rs.getInt(1) == 0) {
                log.info("Adding {}.{}", table, column);
                statement.execute("ALTER TABLE " + table + " ADD COLUMN " + column + " CHAR(36) NULL");
            }
        }
        try (ResultSet rs = statement.executeQuery(
                """
                SELECT COUNT(*) FROM information_schema.table_constraints
                WHERE table_schema = DATABASE()
                  AND table_name = '%s'
                  AND constraint_name = '%s'
                """.formatted(table, constraint))) {
            rs.next();
            if (rs.getInt(1) == 0) {
                statement.execute(
                        "ALTER TABLE " + table + " ADD CONSTRAINT " + constraint
                                + " FOREIGN KEY (" + column + ") REFERENCES " + referencedTable + "(id)");
            }
        }
    }
}
