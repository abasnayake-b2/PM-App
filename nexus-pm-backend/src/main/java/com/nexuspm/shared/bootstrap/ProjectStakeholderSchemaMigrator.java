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
 * Adds the project delivery manager and the project manager / deployment engineer
 * assignment tables before Hibernate schema validation.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
@Slf4j
public class ProjectStakeholderSchemaMigrator implements BeanPostProcessor {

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
            addColumnIfMissing(
                    statement,
                    "delivery_manager_management_id",
                    "ALTER TABLE project ADD COLUMN delivery_manager_management_id CHAR(36) NULL");
            addConstraintIfMissing(
                    statement,
                    "fk_project_delivery_manager",
                    """
                    ALTER TABLE project
                    ADD CONSTRAINT fk_project_delivery_manager
                    FOREIGN KEY (delivery_manager_management_id) REFERENCES team_management(id)
                    """);
            ensureTable(
                    statement,
                    "project_manager",
                    """
                    CREATE TABLE project_manager (
                        id          CHAR(36) NOT NULL PRIMARY KEY,
                        project_id  CHAR(36) NOT NULL,
                        employee_id CHAR(36) NOT NULL,
                        UNIQUE KEY uk_project_manager (project_id, employee_id),
                        CONSTRAINT fk_project_manager_project FOREIGN KEY (project_id) REFERENCES project(id) ON DELETE CASCADE,
                        CONSTRAINT fk_project_manager_employee FOREIGN KEY (employee_id) REFERENCES employee(id) ON DELETE CASCADE
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                    """);
            ensureTable(
                    statement,
                    "project_deployment_engineer",
                    """
                    CREATE TABLE project_deployment_engineer (
                        id          CHAR(36) NOT NULL PRIMARY KEY,
                        project_id  CHAR(36) NOT NULL,
                        employee_id CHAR(36) NOT NULL,
                        UNIQUE KEY uk_project_deployment_engineer (project_id, employee_id),
                        CONSTRAINT fk_project_de_project FOREIGN KEY (project_id) REFERENCES project(id) ON DELETE CASCADE,
                        CONSTRAINT fk_project_de_employee FOREIGN KEY (employee_id) REFERENCES employee(id) ON DELETE CASCADE
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                    """);
        } catch (Exception ex) {
            migrated = false;
            throw new IllegalStateException("Failed to add project stakeholder columns", ex);
        }
        return bean;
    }

    private static void addColumnIfMissing(Statement statement, String column, String ddl) throws Exception {
        try (ResultSet rs = statement.executeQuery(
                """
                SELECT COUNT(*) FROM information_schema.columns
                WHERE table_schema = DATABASE()
                  AND table_name = 'project'
                  AND column_name = '%s'
                """.formatted(column))) {
            rs.next();
            if (rs.getInt(1) == 0) {
                log.info("Adding project.{}", column);
                statement.execute(ddl);
            }
        }
    }

    private static void addConstraintIfMissing(Statement statement, String constraint, String ddl) throws Exception {
        try (ResultSet rs = statement.executeQuery(
                """
                SELECT COUNT(*) FROM information_schema.table_constraints
                WHERE table_schema = DATABASE()
                  AND table_name = 'project'
                  AND constraint_name = '%s'
                """.formatted(constraint))) {
            rs.next();
            if (rs.getInt(1) == 0) {
                log.info("Adding constraint {}", constraint);
                statement.execute(ddl);
            }
        }
    }

    private static void ensureTable(Statement statement, String table, String ddl) throws Exception {
        try (ResultSet rs = statement.executeQuery(
                """
                SELECT COUNT(*) FROM information_schema.tables
                WHERE table_schema = DATABASE() AND table_name = '%s'
                """.formatted(table))) {
            rs.next();
            if (rs.getInt(1) == 0) {
                log.info("Creating {} table", table);
                statement.execute(ddl);
            }
        }
    }
}
