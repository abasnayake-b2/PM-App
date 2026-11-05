-- Project Manager ranks and Deployment Engineer ranks.

CREATE TABLE IF NOT EXISTS pm_rank (
    id          CHAR(36)     NOT NULL PRIMARY KEY,
    name        VARCHAR(150) NOT NULL UNIQUE,
    sort_order  INT          NOT NULL DEFAULT 0,
    created_by  CHAR(36)     NULL,
    updated_by  CHAR(36)     NULL,
    created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO pm_rank (id, name, sort_order) VALUES
('b2000001-0000-0000-0000-000000000001', 'Senior PM', 1),
('b2000001-0000-0000-0000-000000000002', 'PM', 2),
('b2000001-0000-0000-0000-000000000003', 'Coordinator', 3);

CREATE TABLE IF NOT EXISTS deployment_engineer_rank (
    id          CHAR(36)     NOT NULL PRIMARY KEY,
    name        VARCHAR(150) NOT NULL UNIQUE,
    sort_order  INT          NOT NULL DEFAULT 0,
    created_by  CHAR(36)     NULL,
    updated_by  CHAR(36)     NULL,
    created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO deployment_engineer_rank (id, name, sort_order) VALUES
('b2000002-0000-0000-0000-000000000001', 'Deployment Support Engineer', 1),
('b2000002-0000-0000-0000-000000000002', 'Senior Deployment Support Engineer', 2);

SET @col := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'employee' AND column_name = 'pm_rank_id'
);
SET @sql := IF(@col = 0, 'ALTER TABLE employee ADD COLUMN pm_rank_id CHAR(36) NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @fk := (
    SELECT COUNT(*) FROM information_schema.table_constraints
    WHERE table_schema = DATABASE() AND table_name = 'employee' AND constraint_name = 'fk_employee_pm_rank'
);
SET @sql := IF(@fk = 0,
    'ALTER TABLE employee ADD CONSTRAINT fk_employee_pm_rank FOREIGN KEY (pm_rank_id) REFERENCES pm_rank(id)',
    'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @col := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'employee' AND column_name = 'deployment_engineer_rank_id'
);
SET @sql := IF(@col = 0, 'ALTER TABLE employee ADD COLUMN deployment_engineer_rank_id CHAR(36) NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @fk := (
    SELECT COUNT(*) FROM information_schema.table_constraints
    WHERE table_schema = DATABASE() AND table_name = 'employee' AND constraint_name = 'fk_employee_deployment_engineer_rank'
);
SET @sql := IF(@fk = 0,
    'ALTER TABLE employee ADD CONSTRAINT fk_employee_deployment_engineer_rank FOREIGN KEY (deployment_engineer_rank_id) REFERENCES deployment_engineer_rank(id)',
    'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @col := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'project' AND column_name = 'delivery_manager_management_id'
);
SET @sql := IF(@col = 0,
    'ALTER TABLE project ADD COLUMN delivery_manager_management_id CHAR(36) NULL',
    'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @fk := (
    SELECT COUNT(*) FROM information_schema.table_constraints
    WHERE table_schema = DATABASE() AND table_name = 'project' AND constraint_name = 'fk_project_delivery_manager'
);
SET @sql := IF(@fk = 0,
    'ALTER TABLE project ADD CONSTRAINT fk_project_delivery_manager FOREIGN KEY (delivery_manager_management_id) REFERENCES team_management(id)',
    'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS project_manager (
    id          CHAR(36) NOT NULL PRIMARY KEY,
    project_id  CHAR(36) NOT NULL,
    employee_id CHAR(36) NOT NULL,
    UNIQUE KEY uk_project_manager (project_id, employee_id),
    CONSTRAINT fk_project_manager_project FOREIGN KEY (project_id) REFERENCES project(id) ON DELETE CASCADE,
    CONSTRAINT fk_project_manager_employee FOREIGN KEY (employee_id) REFERENCES employee(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS project_deployment_engineer (
    id          CHAR(36) NOT NULL PRIMARY KEY,
    project_id  CHAR(36) NOT NULL,
    employee_id CHAR(36) NOT NULL,
    UNIQUE KEY uk_project_deployment_engineer (project_id, employee_id),
    CONSTRAINT fk_project_de_project FOREIGN KEY (project_id) REFERENCES project(id) ON DELETE CASCADE,
    CONSTRAINT fk_project_de_employee FOREIGN KEY (employee_id) REFERENCES employee(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS project_category (
    id          CHAR(36)     NOT NULL PRIMARY KEY,
    name        VARCHAR(150) NOT NULL UNIQUE,
    sort_order  INT          NOT NULL DEFAULT 0,
    created_by  CHAR(36)     NULL,
    updated_by  CHAR(36)     NULL,
    created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO project_category (id, name, sort_order) VALUES
('b2000003-0000-0000-0000-000000000001', 'BMS', 1),
('b2000003-0000-0000-0000-000000000002', 'AMS', 2);

SET @col := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'project' AND column_name = 'project_category_id'
);
SET @sql := IF(@col = 0, 'ALTER TABLE project ADD COLUMN project_category_id CHAR(36) NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @fk := (
    SELECT COUNT(*) FROM information_schema.table_constraints
    WHERE table_schema = DATABASE() AND table_name = 'project' AND constraint_name = 'fk_project_category'
);
SET @sql := IF(@fk = 0,
    'ALTER TABLE project ADD CONSTRAINT fk_project_category FOREIGN KEY (project_category_id) REFERENCES project_category(id)',
    'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @col := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'employee' AND column_name = 'project_category_id'
);
SET @sql := IF(@col = 0, 'ALTER TABLE employee ADD COLUMN project_category_id CHAR(36) NULL', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @fk := (
    SELECT COUNT(*) FROM information_schema.table_constraints
    WHERE table_schema = DATABASE() AND table_name = 'employee' AND constraint_name = 'fk_employee_project_category'
);
SET @sql := IF(@fk = 0,
    'ALTER TABLE employee ADD CONSTRAINT fk_employee_project_category FOREIGN KEY (project_category_id) REFERENCES project_category(id)',
    'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
