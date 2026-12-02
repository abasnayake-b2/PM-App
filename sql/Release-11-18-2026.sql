-- Employee leave recorded from Resource Utilization.

CREATE TABLE IF NOT EXISTS employee_leave (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS leave_type (
    id          CHAR(36)     NOT NULL PRIMARY KEY,
    name        VARCHAR(150) NOT NULL,
    sort_order  INT          NOT NULL DEFAULT 0,
    created_by  CHAR(36)     NULL,
    updated_by  CHAR(36)     NULL,
    created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_leave_type_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @col := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'employee_leave' AND column_name = 'leave_type_id'
);
SET @sql := IF(@col = 0, 'ALTER TABLE employee_leave ADD COLUMN leave_type_id CHAR(36) NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @fk := (
    SELECT COUNT(*) FROM information_schema.table_constraints
    WHERE table_schema = DATABASE() AND constraint_name = 'fk_employee_leave_type'
);
SET @sql := IF(
    @fk = 0,
    'ALTER TABLE employee_leave ADD CONSTRAINT fk_employee_leave_type FOREIGN KEY (leave_type_id) REFERENCES leave_type(id) ON DELETE SET NULL',
    'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

INSERT INTO leave_type (id, name, sort_order)
SELECT 'b2000004-0000-0000-0000-000000000001', 'Annual', 1
WHERE NOT EXISTS (SELECT 1 FROM leave_type WHERE name = 'Annual');

INSERT INTO leave_type (id, name, sort_order)
SELECT 'b2000004-0000-0000-0000-000000000002', 'Casual', 2
WHERE NOT EXISTS (SELECT 1 FROM leave_type WHERE name = 'Casual');

INSERT INTO leave_type (id, name, sort_order)
SELECT 'b2000004-0000-0000-0000-000000000003', 'Sick', 3
WHERE NOT EXISTS (SELECT 1 FROM leave_type WHERE name = 'Sick');

INSERT INTO leave_type (id, name, sort_order)
SELECT 'b2000004-0000-0000-0000-000000000004', 'Lieu Leave', 4
WHERE NOT EXISTS (SELECT 1 FROM leave_type WHERE name = 'Lieu Leave');
