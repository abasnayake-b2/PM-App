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
 * Ensures employee_leave exists before Hibernate schema validation.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
@Slf4j
public class EmployeeLeaveSchemaMigrator implements BeanPostProcessor {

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
            try (ResultSet rs = statement.executeQuery(
                    """
                    SELECT COUNT(*) FROM information_schema.tables
                    WHERE table_schema = DATABASE()
                      AND table_name = 'employee_leave'
                    """)) {
                rs.next();
                if (rs.getInt(1) > 0) {
                    return bean;
                }
            }
            log.info("Creating employee_leave table (pre-JPA)");
            statement.execute("""
                    CREATE TABLE employee_leave (
                        id          CHAR(36)     NOT NULL PRIMARY KEY,
                        employee_id CHAR(36)     NOT NULL,
                        from_date   DATE         NOT NULL,
                        to_date     DATE         NOT NULL,
                        note        VARCHAR(200) NULL,
                        created_by  CHAR(36)     NULL,
                        updated_by  CHAR(36)     NULL,
                        created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                        KEY idx_employee_leave_employee (employee_id, from_date),
                        CONSTRAINT fk_employee_leave_employee FOREIGN KEY (employee_id) REFERENCES employee(id)
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                    """);
        } catch (Exception e) {
            migrated = false;
            throw new IllegalStateException("Failed to ensure employee_leave table", e);
        }
        return bean;
    }
}
