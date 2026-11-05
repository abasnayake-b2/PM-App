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
 * Creates PM rank and Deployment Engineer rank tables and seeds the initial lists
 * before Hibernate schema validation.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
@Slf4j
public class RankSchemaMigrator implements BeanPostProcessor {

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
            ensureTable(statement, "pm_rank");
            seedIfEmpty(
                    statement,
                    "pm_rank",
                    """
                    INSERT INTO pm_rank (id, name, sort_order) VALUES
                    ('b2000001-0000-0000-0000-000000000001', 'Senior PM', 1),
                    ('b2000001-0000-0000-0000-000000000002', 'PM', 2),
                    ('b2000001-0000-0000-0000-000000000003', 'Coordinator', 3)
                    """);
            ensureTable(statement, "deployment_engineer_rank");
            seedIfEmpty(
                    statement,
                    "deployment_engineer_rank",
                    """
                    INSERT INTO deployment_engineer_rank (id, name, sort_order) VALUES
                    ('b2000002-0000-0000-0000-000000000001', 'Deployment Support Engineer', 1),
                    ('b2000002-0000-0000-0000-000000000002', 'Senior Deployment Support Engineer', 2)
                    """);
            addEmployeeRankColumn(statement, "pm_rank_id", "fk_employee_pm_rank", "pm_rank");
            addEmployeeRankColumn(
                    statement,
                    "deployment_engineer_rank_id",
                    "fk_employee_deployment_engineer_rank",
                    "deployment_engineer_rank");
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to prepare rank reference tables", ex);
        }
        return bean;
    }

    private static void ensureTable(Statement statement, String table) throws Exception {
        try (ResultSet rs = statement.executeQuery(
                """
                SELECT COUNT(*) FROM information_schema.tables
                WHERE table_schema = DATABASE() AND table_name = '%s'
                """.formatted(table))) {
            rs.next();
            if (rs.getInt(1) > 0) {
                return;
            }
        }
        log.info("Creating {} table (pre-JPA)", table);
        statement.execute(
                """
                CREATE TABLE %s (
                    id          CHAR(36)     NOT NULL PRIMARY KEY,
                    name        VARCHAR(150) NOT NULL UNIQUE,
                    sort_order  INT          NOT NULL DEFAULT 0,
                    created_by  CHAR(36)     NULL,
                    updated_by  CHAR(36)     NULL,
                    created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """.formatted(table));
    }

    private static void seedIfEmpty(Statement statement, String table, String insertSql) throws Exception {
        try (ResultSet rs = statement.executeQuery("SELECT COUNT(*) FROM " + table)) {
            rs.next();
            if (rs.getInt(1) > 0) {
                return;
            }
        }
        log.info("Seeding default {}", table);
        statement.execute(insertSql);
    }

    private static void addEmployeeRankColumn(
            Statement statement, String column, String constraint, String referencedTable) throws Exception {
        try (ResultSet rs = statement.executeQuery(
                """
                SELECT COUNT(*) FROM information_schema.columns
                WHERE table_schema = DATABASE()
                  AND table_name = 'employee'
                  AND column_name = '%s'
                """.formatted(column))) {
            rs.next();
            if (rs.getInt(1) == 0) {
                log.info("Adding employee.{}", column);
                statement.execute("ALTER TABLE employee ADD COLUMN " + column + " CHAR(36) NULL");
            }
        }
        try (ResultSet rs = statement.executeQuery(
                """
                SELECT COUNT(*) FROM information_schema.table_constraints
                WHERE table_schema = DATABASE()
                  AND table_name = 'employee'
                  AND constraint_name = '%s'
                """.formatted(constraint))) {
            rs.next();
            if (rs.getInt(1) == 0) {
                statement.execute(
                        "ALTER TABLE employee ADD CONSTRAINT " + constraint
                                + " FOREIGN KEY (" + column + ") REFERENCES " + referencedTable + "(id)");
            }
        }
    }
}
