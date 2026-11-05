package com.nexuspm.resource;

import com.nexuspm.issue.entity.RdIssue;
import com.nexuspm.issue.repository.RdIssueRepository;
import com.nexuspm.lookup.TaskCategoryKind;
import com.nexuspm.lookup.entity.TaskCategory;
import com.nexuspm.lookup.entity.WorkCategory;
import com.nexuspm.lookup.repository.TaskCategoryRepository;
import com.nexuspm.lookup.repository.WorkCategoryRepository;
import com.nexuspm.project.entity.Project;
import com.nexuspm.project.entity.ProjectTask;
import com.nexuspm.project.repository.ProjectRepository;
import com.nexuspm.project.repository.ProjectTaskRepository;
import com.nexuspm.resource.dto.AllocationImportResult;
import com.nexuspm.resource.entity.Allocation;
import com.nexuspm.resource.entity.NonProjectTask;
import com.nexuspm.resource.mapper.ResourceMapper;
import com.nexuspm.resource.repository.AllocationRepository;
import com.nexuspm.resource.repository.NonProjectTaskRepository;
import com.nexuspm.shared.audit.AuditLogService;
import com.nexuspm.shared.config.DfnPmProperties;
import com.nexuspm.shared.exception.BusinessException;
import com.nexuspm.shared.security.SecurityUtils;
import com.nexuspm.shared.util.ExcelUploadValidator;
import com.nexuspm.user.entity.Employee;
import com.nexuspm.user.repository.EmployeeRepository;
import lombok.RequiredArgsConstructor;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.springframework.dao.IncorrectResultSizeDataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.InputStream;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
public class AllocationTimelineImportService {

    private static final LocalDate OPEN_ENDED = LocalDate.of(9999, 12, 31);
    private static final int MAX_ERRORS = 40;

    private static final Pattern PROJECT_TASK = Pattern.compile(
            "(?i).*?-PT-(\\d+)\\s*(?:[\\u2014\\u2013\\-]\\s*(.*))?$");

    private final AllocationRepository allocationRepository;
    private final EmployeeRepository employeeRepository;
    private final ProjectRepository projectRepository;
    private final ProjectTaskRepository projectTaskRepository;
    private final RdIssueRepository rdIssueRepository;
    private final WorkCategoryRepository workCategoryRepository;
    private final TaskCategoryRepository taskCategoryRepository;
    private final NonProjectTaskRepository nonProjectTaskRepository;
    private final AuditLogService auditLogService;
    private final DfnPmProperties properties;

    @Transactional
    public AllocationImportResult importUtilization(MultipartFile file) {
        if (!SecurityUtils.isManagerOrAbove()) {
            throw new BusinessException("ACCESS_DENIED", "Only managers can update allocations", 403);
        }
        ExcelUploadValidator.validate(file, properties);

        int updated = 0;
        int created = 0;
        int unchanged = 0;
        int skipped = 0;
        List<String> errors = new ArrayList<>();
        List<ImportRow> parsed = new ArrayList<>();
        DataFormatter formatter = new DataFormatter();

        try (InputStream input = file.getInputStream(); Workbook workbook = WorkbookFactory.create(input)) {
            Sheet sheet = findDetailSheet(workbook);
            if (sheet == null) {
                throw new BusinessException(
                        "IMPORT_FAILED",
                        "The workbook needs an Allocations Detail sheet from the Resource Utilization export",
                        400);
            }
            Row header = sheet.getRow(0);
            Map<String, Integer> columns = headerColumns(header, formatter);
            Integer resourceCol = columns.get("resource");
            Integer projectCol = columns.get("project");
            Integer allocatedCol = firstColumn(columns, "allocated", "allocatedpct", "utilization", "utilisation");
            Integer fromCol = columns.get("from");
            if (resourceCol == null || projectCol == null || allocatedCol == null || fromCol == null) {
                throw new BusinessException(
                        "IMPORT_FAILED",
                        "Allocations Detail must include Resource, Project, Allocated %, and From columns",
                        400);
            }
            Integer issueCol = columns.get("issue");
            Integer toCol = columns.get("to");
            Integer roleCol = columns.get("role");
            Integer billableCol = columns.get("billable");

            for (int rowIdx = 1; rowIdx <= sheet.getLastRowNum(); rowIdx++) {
                Row row = sheet.getRow(rowIdx);
                if (row == null || isRowEmpty(row, formatter)) {
                    continue;
                }
                String projectName = cellText(row, projectCol, formatter);
                if (projectName.isBlank() || projectName.toLowerCase(Locale.ROOT).contains("on bench")) {
                    skipped++;
                    continue;
                }
                String resource = cellText(row, resourceCol, formatter);
                String issue = issueCol == null ? "" : cellText(row, issueCol, formatter);
                String role = roleCol == null ? "" : cellText(row, roleCol, formatter);
                String billableText = billableCol == null ? "" : cellText(row, billableCol, formatter);
                Integer percentage = readPercentage(row.getCell(allocatedCol), formatter);
                LocalDate from = readDate(row.getCell(fromCol), formatter, false);
                LocalDate to = toCol == null ? null : readDate(row.getCell(toCol), formatter, true);
                int excelRow = rowIdx + 1;

                if (resource.isBlank()) {
                    addError(errors, "Row " + excelRow + ": Resource is required");
                    continue;
                }
                if (percentage == null) {
                    addError(errors, "Row " + excelRow + ": Allocated % must be a number from 1 to 100");
                    continue;
                }
                if (from == null) {
                    addError(errors, "Row " + excelRow + ": From date is required");
                    continue;
                }
                parsed.add(new ImportRow(
                        excelRow, resource, projectName, issue, role, billableText, percentage, from, to));
            }
            int[] counts = replaceWithFile(parsed, errors);
            created += counts[0];
            updated += counts[1];
        } catch (BusinessException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new BusinessException("IMPORT_FAILED", "Failed to read Excel file: " + ex.getMessage(), 400);
        }

        return AllocationImportResult.builder()
                .updated(updated)
                .created(created)
                .unchanged(unchanged)
                .skipped(skipped)
                .errors(errors)
                .build();
    }

    private int[] replaceWithFile(List<ImportRow> rows, List<String> errors) {
        int created = 0;
        int removed = 0;
        Map<String, List<ImportRow>> byPerson = new java.util.LinkedHashMap<>();
        for (ImportRow row : rows) {
            byPerson.computeIfAbsent(norm(row.resource()), key -> new ArrayList<>()).add(row);
        }
        for (List<ImportRow> personRows : byPerson.values()) {
            ImportRow first = personRows.get(0);
            Employee employee = findEmployee(first.resource(), first.excelRow(), errors);
            if (employee == null) {
                continue;
            }
            boolean projectsOk = true;
            for (ImportRow row : personRows) {
                List<Project> projects = projectRepository.findActiveByProductOrNameIgnoreCase(row.projectName().trim());
                if (projects.size() > 1) {
                    addError(errors, "Row " + row.excelRow() + ": More than one project is named " + row.projectName());
                    projectsOk = false;
                }
            }
            if (!projectsOk) {
                continue;
            }
            LocalDate spanStart = personRows.stream().map(ImportRow::from).min(LocalDate::compareTo).orElse(first.from());
            boolean openEnded = personRows.stream().anyMatch(row -> row.to() == null);
            LocalDate spanEnd = openEnded
                    ? OPEN_ENDED
                    : personRows.stream().map(ImportRow::to).max(LocalDate::compareTo).orElse(spanStart);
            List<Allocation> overlapping = allocationRepository.findOverlapping(employee.getId(), spanStart, spanEnd)
                    .stream()
                    .filter(allocation -> !allocation.isDeleted())
                    .filter(allocation -> personRows.stream().anyMatch(row -> overlaps(
                            allocation.getFromDate(),
                            allocation.getToDate(),
                            row.from(),
                            row.to())))
                    .toList();
            String capacityMessage = fileCapacityError(employee, personRows, overlapping);
            if (capacityMessage != null) {
                addError(errors, first.resource() + " — " + capacityMessage);
                continue;
            }
            for (Allocation existing : overlapping) {
                allocationRepository.delete(existing);
                removed++;
            }
            allocationRepository.flush();
            for (ImportRow row : personRows) {
                Allocation createdAllocation = createAllocation(
                        row.resource(),
                        row.projectName(),
                        row.issue(),
                        row.role(),
                        row.billableText(),
                        row.percentage(),
                        row.from(),
                        row.to(),
                        row.excelRow(),
                        errors);
                if (createdAllocation != null) {
                    created++;
                }
            }
        }
        return new int[] {created, removed};
    }

    private String fileCapacityError(Employee employee, List<ImportRow> personRows, List<Allocation> removing) {
        for (ImportRow row : personRows) {
            LocalDate end = row.to() != null ? row.to() : OPEN_ENDED;
            int kept = allocationRepository.findOverlapping(employee.getId(), row.from(), end).stream()
                    .filter(allocation -> !allocation.isDeleted())
                    .filter(allocation -> removing.stream().noneMatch(existing -> existing.getId().equals(allocation.getId())))
                    .mapToInt(allocation -> allocation.getPercentage() != null ? allocation.getPercentage() : 0)
                    .sum();
            int fromFile = personRows.stream()
                    .filter(other -> other != row && overlaps(other.from(), other.to(), row.from(), row.to()))
                    .mapToInt(ImportRow::percentage)
                    .sum();
            int total = kept + fromFile + row.percentage();
            if (total > 100) {
                return "the file would exceed 100% capacity (" + total + "%)";
            }
        }
        return null;
    }

    private static boolean overlaps(LocalDate leftFrom, LocalDate leftTo, LocalDate rightFrom, LocalDate rightTo) {
        LocalDate leftEnd = leftTo != null ? leftTo : OPEN_ENDED;
        LocalDate rightEnd = rightTo != null ? rightTo : OPEN_ENDED;
        if (leftFrom == null || rightFrom == null) {
            return false;
        }
        return !leftEnd.isBefore(rightFrom) && !rightEnd.isBefore(leftFrom);
    }

    private Employee findEmployee(String resource, int excelRow, List<String> errors) {
        try {
            Employee employee = employeeRepository.findByFullNameIgnoreCase(resource.trim()).orElse(null);
            if (employee == null || !"ACTIVE".equalsIgnoreCase(employee.getStatus())) {
                addError(errors, "Row " + excelRow + ": " + resource + " is not an active employee");
                return null;
            }
            return employee;
        } catch (IncorrectResultSizeDataAccessException ex) {
            addError(errors, "Row " + excelRow + ": More than one employee is named " + resource);
            return null;
        }
    }

    private record ImportRow(
            int excelRow,
            String resource,
            String projectName,
            String issue,
            String role,
            String billableText,
            int percentage,
            LocalDate from,
            LocalDate to) {
    }

    private Allocation findAllocation(
            Map<UUID, Allocation> byId,
            Map<String, List<Allocation>> byKey,
            String idText,
            String resource,
            String projectName,
            String issue,
            LocalDate from,
            LocalDate to,
            int excelRow,
            List<String> errors) {
        if (!idText.isBlank()) {
            try {
                Allocation found = byId.get(UUID.fromString(idText.trim()));
                if (found == null) {
                    addError(errors, "Row " + excelRow + ": Allocation was not found");
                    return null;
                }
                return found;
            } catch (IllegalArgumentException ex) {
                addError(errors, "Row " + excelRow + ": Allocation Id is not valid");
                return null;
            }
        }
        String key = matchKey(resource, projectName, issue, from, to);
        List<Allocation> matches = new ArrayList<>(byKey.getOrDefault(key, List.of()));
        if (matches.isEmpty()) {
            String loose = looseKey(resource, projectName, from, to);
            matches = byKey.values().stream()
                    .flatMap(List::stream)
                    .filter(allocation -> loose.equals(looseKey(allocation)))
                    .toList();
        }
        if (matches.isEmpty()) {
            return null;
        }
        if (matches.size() > 1) {
            addError(errors, "Row " + excelRow + ": More than one allocation matches " + resource + " on " + projectName);
            return null;
        }
        return matches.get(0);
    }

    private Allocation createAllocation(
            String resource,
            String projectName,
            String issue,
            String role,
            String billableText,
            int percentage,
            LocalDate from,
            LocalDate to,
            int excelRow,
            List<String> errors) {
        if (to != null && to.isBefore(from)) {
            addError(errors, "Row " + excelRow + ": To date is before From");
            return null;
        }
        Employee employee;
        try {
            employee = employeeRepository.findByFullNameIgnoreCase(resource.trim()).orElse(null);
        } catch (IncorrectResultSizeDataAccessException ex) {
            addError(errors, "Row " + excelRow + ": More than one employee is named " + resource);
            return null;
        }
        if (employee == null || !"ACTIVE".equalsIgnoreCase(employee.getStatus())) {
            addError(errors, "Row " + excelRow + ": " + resource + " is not an active employee");
            return null;
        }
        List<Project> projects = projectRepository.findActiveByProductOrNameIgnoreCase(projectName.trim());
        if (projects.isEmpty()) {
            return createNonProjectAllocation(
                    employee, projectName, issue, role, billableText, percentage, from, to, excelRow, errors);
        }
        if (projects.size() > 1) {
            addError(errors, "Row " + excelRow + ": More than one project is named " + projectName);
            return null;
        }
        Project project = projects.get(0);
        ProjectTask projectTask = null;
        RdIssue rdIssue = null;
        Matcher taskMatch = PROJECT_TASK.matcher(issue.trim());
        if (taskMatch.matches()) {
            int taskNumber = Integer.parseInt(taskMatch.group(1));
            String description = taskMatch.group(2) == null || taskMatch.group(2).isBlank()
                    ? issue.trim()
                    : taskMatch.group(2).trim();
            projectTask = projectTaskRepository.findActiveByProjectId(project.getId()).stream()
                    .filter(task -> task.getTaskNumber() != null && task.getTaskNumber() == taskNumber)
                    .findFirst()
                    .orElseGet(() -> newProjectTask(project, taskNumber, description));
        } else {
            String displayKey = issue.trim();
            int dash = indexOfDash(displayKey);
            if (dash > 0) {
                displayKey = displayKey.substring(0, dash).trim();
            }
            if (!displayKey.isBlank()) {
                rdIssue = rdIssueRepository.findByDisplayKeyIgnoreCaseAndDeletedFalse(displayKey).orElse(null);
            }
            if (rdIssue == null) {
                String description = issue.isBlank() ? project.getName() : issue.trim();
                int taskNumber = projectTaskRepository.findMaxTaskNumber(project.getId()) + 1;
                projectTask = newProjectTask(project, taskNumber, description);
            } else if (rdIssue.getProject() != null && !rdIssue.getProject().getId().equals(project.getId())) {
                addError(errors, "Row " + excelRow + ": " + issue + " does not belong to " + projectName);
                return null;
            }
        }

        Allocation allocation = new Allocation();
        allocation.setId(UUID.randomUUID());
        allocation.setEmployee(employee);
        allocation.setProject(rdIssue != null ? rdIssue.getProject() : project);
        allocation.setIssue(rdIssue);
        allocation.setProjectTask(projectTask);
        allocation.setRoleOnProject(role.isBlank() ? null : role.substring(0, Math.min(role.length(), 50)));
        allocation.setPercentage(percentage);
        allocation.setFromDate(from);
        allocation.setToDate(to);
        allocation.setBillable(billableText.isBlank() || !billableText.equalsIgnoreCase("no"));
        String capacityMessage = capacityError(allocation, percentage);
        if (capacityMessage != null) {
            addError(errors, "Row " + excelRow + ": " + resource + " — " + capacityMessage);
            return null;
        }
        allocationRepository.saveAndFlush(allocation);
        auditLogService.log(
                SecurityUtils.currentUserId(),
                "CREATE",
                "ALLOCATION",
                allocation.getId(),
                employee.getFullName() + " → " + projectName + " " + percentage + "%",
                null);
        return allocation;
    }

    private Allocation createNonProjectAllocation(
            Employee employee,
            String projectName,
            String issue,
            String role,
            String billableText,
            int percentage,
            LocalDate from,
            LocalDate to,
            int excelRow,
            List<String> errors) {
        String description = issue != null && !issue.isBlank() ? issue.trim() : projectName.trim();
        NonProjectTask task = new NonProjectTask();
        task.setId(UUID.randomUUID());
        task.setDescription(description);

        Allocation allocation = new Allocation();
        allocation.setId(UUID.randomUUID());
        allocation.setEmployee(employee);
        allocation.setNonProjectTask(task);
        allocation.setWorkCategory(workCategoryRepository.findByNameIgnoreCase(projectName.trim()).orElse(null));
        allocation.setTaskCategory(nonProjectTaskCategory());
        allocation.setRoleOnProject(role.isBlank() ? null : role.substring(0, Math.min(role.length(), 50)));
        allocation.setPercentage(percentage);
        allocation.setFromDate(from);
        allocation.setToDate(to);
        allocation.setBillable(billableText.isBlank() || !billableText.equalsIgnoreCase("no"));
        String capacityMessage = capacityError(allocation, percentage);
        if (capacityMessage != null) {
            addError(errors, "Row " + excelRow + ": " + employee.getFullName() + " — " + capacityMessage);
            return null;
        }
        nonProjectTaskRepository.save(task);
        allocationRepository.saveAndFlush(allocation);
        auditLogService.log(
                SecurityUtils.currentUserId(),
                "CREATE",
                "ALLOCATION",
                allocation.getId(),
                employee.getFullName() + " → " + projectName + " " + percentage + "%",
                null);
        return allocation;
    }

    private TaskCategory nonProjectTaskCategory() {
        TaskCategory fallback = null;
        for (TaskCategory category : taskCategoryRepository.findAllByOrderBySortOrderAscNameAsc()) {
            if (!TaskCategoryKind.isNonProjectRelated(category)) {
                continue;
            }
            String name = category.getName() == null ? "" : category.getName().toLowerCase(Locale.ROOT);
            if (name.contains("non")) {
                return category;
            }
            if (fallback == null) {
                fallback = category;
            }
        }
        return fallback;
    }

    private ProjectTask newProjectTask(Project project, int taskNumber, String description) {
        ProjectTask task = new ProjectTask();
        task.setId(UUID.randomUUID());
        task.setProject(project);
        task.setTaskNumber(taskNumber);
        task.setDescription(description.isBlank() ? project.getName() : description);
        return projectTaskRepository.saveAndFlush(task);
    }

    private static int indexOfDash(String value) {
        int em = value.indexOf('\u2014');
        int en = value.indexOf('\u2013');
        int hyphen = value.indexOf(" - ");
        int best = -1;
        for (int index : new int[] {em, en, hyphen}) {
            if (index >= 0 && (best < 0 || index < best)) {
                best = index;
            }
        }
        return best;
    }

    private static String looseKey(String resource, String project, LocalDate from, LocalDate to) {
        return norm(resource) + "|" + norm(project) + "|" + (from != null ? from : "") + "|" + (to != null ? to : "ongoing");
    }

    private static String looseKey(Allocation allocation) {
        String resource = allocation.getEmployee() != null ? allocation.getEmployee().getFullName() : "";
        return looseKey(resource, displayProjectName(allocation), allocation.getFromDate(), allocation.getToDate());
    }

    private String capacityError(Allocation allocation, int newPercentage) {
        LocalDate from = allocation.getFromDate();
        LocalDate to = allocation.getToDate() != null ? allocation.getToDate() : OPEN_ENDED;
        List<Allocation> overlapping = allocationRepository
                .findOverlapping(allocation.getEmployee().getId(), from, to)
                .stream()
                .filter(other -> !other.isDeleted())
                .filter(other -> other.getId() == null || !other.getId().equals(allocation.getId()))
                .toList();
        int existing = overlapping.stream().mapToInt(other -> other.getPercentage() != null ? other.getPercentage() : 0).sum();
        int total = existing + newPercentage;
        if (total > 100) {
            return "allocation would exceed 100% capacity (" + total + "%)";
        }
        return null;
    }

    private static Sheet findDetailSheet(Workbook workbook) {
        Sheet named = workbook.getSheet("Allocations Detail");
        if (named != null) {
            return named;
        }
        DataFormatter formatter = new DataFormatter();
        for (int i = 0; i < workbook.getNumberOfSheets(); i++) {
            Sheet sheet = workbook.getSheetAt(i);
            Row header = sheet.getRow(0);
            if (header == null) {
                continue;
            }
            Map<String, Integer> columns = headerColumns(header, formatter);
            if (columns.containsKey("resource") && (columns.containsKey("allocated") || columns.containsKey("allocatedpct"))) {
                return sheet;
            }
        }
        return null;
    }

    private static Map<String, Integer> headerColumns(Row header, DataFormatter formatter) {
        Map<String, Integer> columns = new HashMap<>();
        if (header == null) {
            return columns;
        }
        for (int i = 0; i < header.getLastCellNum(); i++) {
            String key = headerKey(cellText(header, i, formatter));
            if (!key.isBlank()) {
                columns.putIfAbsent(key, i);
            }
        }
        return columns;
    }

    private static Integer firstColumn(Map<String, Integer> columns, String... keys) {
        for (String key : keys) {
            Integer index = columns.get(key);
            if (index != null) {
                return index;
            }
        }
        return null;
    }

    private static String matchKey(Allocation allocation) {
        String resource = allocation.getEmployee() != null ? allocation.getEmployee().getFullName() : "";
        return matchKey(
                resource,
                displayProjectName(allocation),
                ResourceMapper.targetTitle(allocation),
                allocation.getFromDate(),
                allocation.getToDate());
    }

    private static String matchKey(String resource, String project, String issue, LocalDate from, LocalDate to) {
        return norm(resource) + "|" + norm(project) + "|" + norm(issue) + "|"
                + (from != null ? from : "") + "|" + (to != null ? to : "ongoing");
    }

    private static String displayProjectName(Allocation allocation) {
        Project project = allocation.getProject();
        if (project != null && project.getName() != null && !project.getName().isBlank()) {
            return project.getName();
        }
        WorkCategory workCategory = allocation.getWorkCategory();
        if (workCategory != null && workCategory.getName() != null && !workCategory.getName().isBlank()) {
            return workCategory.getName();
        }
        TaskCategory taskCategory = allocation.getTaskCategory();
        if (taskCategory != null && taskCategory.getName() != null && !taskCategory.getName().isBlank()) {
            return taskCategory.getName();
        }
        return "Non-project";
    }

    private static String norm(String value) {
        if (value == null) {
            return "";
        }
        String cleaned = value.trim()
                .replace('\u2014', '-')
                .replace('\u2013', '-')
                .replace('\u2212', '-');
        return cleaned.replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    private static String headerKey(String value) {
        return value.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
    }

    private static String cellText(Row row, int index, DataFormatter formatter) {
        if (row == null) {
            return "";
        }
        Cell cell = row.getCell(index);
        if (cell == null) {
            return "";
        }
        return formatter.formatCellValue(cell).trim();
    }

    private static boolean isRowEmpty(Row row, DataFormatter formatter) {
        for (int i = 0; i < row.getLastCellNum(); i++) {
            if (!cellText(row, i, formatter).isBlank()) {
                return false;
            }
        }
        return true;
    }

    private static Integer readPercentage(Cell cell, DataFormatter formatter) {
        if (cell == null) {
            return null;
        }
        String text = formatter.formatCellValue(cell).trim();
        if (text.endsWith("%")) {
            text = text.substring(0, text.length() - 1).trim();
        }
        if (text.isBlank()) {
            return null;
        }
        try {
            double value = Double.parseDouble(text.replace(",", ""));
            int rounded = (int) Math.round(value);
            if (rounded < 1 || rounded > 100) {
                return null;
            }
            return rounded;
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private static LocalDate readDate(Cell cell, DataFormatter formatter, boolean allowOngoing) {
        if (cell == null) {
            return null;
        }
        if (cell.getCellType() == org.apache.poi.ss.usermodel.CellType.NUMERIC && DateUtil.isCellDateFormatted(cell)) {
            return cell.getLocalDateTimeCellValue().toLocalDate();
        }
        String text = formatter.formatCellValue(cell).trim();
        if (text.isBlank() || (allowOngoing && text.equalsIgnoreCase("ongoing"))) {
            return null;
        }
        try {
            return LocalDate.parse(text);
        } catch (DateTimeParseException ex) {
            return null;
        }
    }

    private static void addError(List<String> errors, String message) {
        if (errors.size() < MAX_ERRORS) {
            errors.add(message);
        }
    }
}
