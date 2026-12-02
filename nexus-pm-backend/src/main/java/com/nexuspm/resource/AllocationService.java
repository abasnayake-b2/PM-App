package com.nexuspm.resource;

import com.nexuspm.issue.entity.RdIssue;
import com.nexuspm.issue.entity.RdIssueTask;
import com.nexuspm.issue.repository.RdIssueRepository;
import com.nexuspm.issue.repository.RdIssueTaskRepository;
import com.nexuspm.lookup.TaskCategoryKind;
import com.nexuspm.lookup.WorkCategoryScopeService;
import com.nexuspm.lookup.entity.TaskCategory;
import com.nexuspm.lookup.entity.TaskType;
import com.nexuspm.lookup.entity.WorkCategory;
import com.nexuspm.lookup.repository.TaskCategoryRepository;
import com.nexuspm.lookup.repository.TaskTypeRepository;
import com.nexuspm.lookup.repository.WorkCategoryRepository;
import com.nexuspm.project.ProjectService;
import com.nexuspm.project.entity.Project;
import com.nexuspm.project.entity.ProjectTask;
import com.nexuspm.project.repository.ProjectTaskRepository;
import com.nexuspm.resource.dto.*;
import com.nexuspm.resource.entity.Allocation;
import com.nexuspm.resource.entity.NonProjectTask;
import com.nexuspm.resource.exception.OverAllocationException;
import com.nexuspm.resource.mapper.ResourceMapper;
import com.nexuspm.resource.repository.AllocationRepository;
import com.nexuspm.resource.repository.NonProjectTaskRepository;
import com.nexuspm.notification.NotificationService;
import com.nexuspm.shared.audit.AuditLogService;
import com.nexuspm.shared.exception.BusinessException;
import com.nexuspm.shared.security.SecurityUtils;
import com.nexuspm.shared.storage.ProfilePictureStorageService;
import com.nexuspm.auth.repository.UserAuthRepository;
import com.nexuspm.user.ActiveRosterStatus;
import com.nexuspm.user.EmployeeRosterRefs;
import com.nexuspm.user.ManagerTeamService;
import com.nexuspm.user.entity.Employee;
import com.nexuspm.user.repository.EmployeeRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;
import java.util.stream.Stream;

@Service
@RequiredArgsConstructor
public class AllocationService {

    /** MySQL DATE max; {@link LocalDate#MAX} overflows and binds as an invalid date. */
    private static final LocalDate OPEN_ENDED_RANGE_END = LocalDate.of(9999, 12, 31);


    private final AllocationRepository allocationRepository;
    private final EmployeeRepository employeeRepository;
    private final UserAuthRepository userAuthRepository;
    private final RdIssueRepository issueRepository;
    private final RdIssueTaskRepository rdIssueTaskRepository;
    private final ProjectTaskRepository projectTaskRepository;
    private final TaskTypeRepository taskTypeRepository;
    private final TaskCategoryRepository taskCategoryRepository;
    private final WorkCategoryRepository workCategoryRepository;
    private final NonProjectTaskRepository nonProjectTaskRepository;
    private final ProjectService projectService;
    private final ResourceMapper resourceMapper;
    private final AuditLogService auditLogService;
    private final NotificationService notificationService;
    private final ManagerTeamService managerTeamService;
    private final WorkCategoryScopeService workCategoryScopeService;

    @Transactional(readOnly = true)
    public List<AllocationResponse> listAllocations(
            UUID projectId, UUID issueId, UUID employeeId, LocalDate asOf, LocalDate from, LocalDate to) {
        verifyListAccess(projectId, issueId, employeeId);
        List<UUID> scopedProjectIds = resolveScopedProjectIds(projectId, issueId);
        if (scopedProjectIds != null && scopedProjectIds.isEmpty()) {
            return List.of();
        }

        if (issueId != null) {
            return mapAndScope(allocationRepository.findByIssue(issueId), scopedProjectIds);
        }

        if (employeeId != null && from != null) {
            LocalDate rangeEnd = to != null ? to : OPEN_ENDED_RANGE_END;
            return mapAndScope(
                    allocationRepository.findOverlapping(employeeId, from, rangeEnd).stream()
                            .filter(a -> projectId == null
                                    || (a.getProject() != null && a.getProject().getId().equals(projectId)))
                            .toList(),
                    scopedProjectIds);
        }

        if (employeeId != null && projectId == null) {
            return mapAndScope(allocationRepository.findByEmployee(employeeId), scopedProjectIds);
        }

        if (projectId != null && employeeId == null && asOf == null) {
            return mapAndScope(allocationRepository.findByProject(projectId), scopedProjectIds);
        }

        LocalDate effectiveDate = asOf != null ? asOf : LocalDate.now();
        if (scopedProjectIds != null) {
            return mapAndScope(
                    allocationRepository.findActiveForProjects(
                            scopedProjectIds, issueId, employeeId, effectiveDate),
                    null);
        }
        return mapAndScope(
                allocationRepository.findActive(projectId, issueId, employeeId, effectiveDate),
                null);
    }

    @Transactional(readOnly = true)
    public List<CapacityResponse> getCapacity(
            LocalDate from, LocalDate to, LocalDate asOf, String team, String department, String designationCode,
            String engineeringManager, String name, UUID workCategoryId) {
        LocalDate rangeStart = from != null ? from : LocalDate.now().withDayOfMonth(1);
        LocalDate rangeEnd = to != null ? to : rangeStart.plusMonths(5).withDayOfMonth(rangeStart.plusMonths(5).lengthOfMonth());
        LocalDate snapshotAsOf = asOf != null ? asOf : LocalDate.now();

        String nameFilter = name != null && !name.isBlank() ? name.trim() : null;
        String teamFilter = team != null && !team.isBlank() ? team.trim() : null;
        String departmentFilter = department != null && !department.isBlank() ? department.trim() : null;
        String designationFilter = designationCode != null && !designationCode.isBlank()
                ? designationCode.trim()
                : null;
        String engineeringManagerFilter = engineeringManager != null && !engineeringManager.isBlank()
                ? engineeringManager.trim()
                : null;

        boolean seeAllAllocations = SecurityUtils.isAdmin() || SecurityUtils.hasOrgWideVisibility();

        List<Employee> rosterEmployees = employeeRepository.findActiveRosterFiltered(
                nameFilter, teamFilter, departmentFilter, designationFilter, engineeringManagerFilter);

        if (!seeAllAllocations) {
            UUID viewerId = SecurityUtils.currentUserId();
            Map<UUID, Employee> teamById = new LinkedHashMap<>();
            managerTeamService.resolveTeam(viewerId).forEach(member -> teamById.put(member.getId(), member));

            rosterEmployees.stream()
                    .filter(employee -> ActiveRosterStatus.isActive(employee.getStatus()))
                    .forEach(employee -> teamById.putIfAbsent(employee.getId(), employee));

            rosterEmployees = teamById.values().stream()
                    .filter(employee -> ActiveRosterStatus.isActive(employee.getStatus()))
                    .filter(employee -> matchesRosterFilters(
                            employee, nameFilter, teamFilter, departmentFilter, designationFilter, engineeringManagerFilter))
                    .sorted(Comparator.comparing(Employee::getLastName).thenComparing(Employee::getFirstName))
                    .toList();
        }

        List<Allocation> inRange;
        List<Allocation> activeAtAsOf;
        if (seeAllAllocations) {
            inRange = allocationRepository.findInRange(rangeStart, rangeEnd, null);
            activeAtAsOf = allocationRepository.findActive(null, null, null, snapshotAsOf);
        } else if (rosterEmployees.isEmpty()) {
            inRange = List.of();
            activeAtAsOf = List.of();
        } else {
            List<UUID> rosterIds = rosterEmployees.stream().map(Employee::getId).toList();
            inRange = allocationRepository.findInRangeForEmployees(rangeStart, rangeEnd, rosterIds);
            activeAtAsOf = allocationRepository.findActiveForEmployees(rosterIds, snapshotAsOf);
        }

        Map<UUID, List<Allocation>> periodByEmployee = inRange.stream()
                .collect(Collectors.groupingBy(a -> a.getEmployee().getId()));
        Map<UUID, List<Allocation>> asOfByEmployee = activeAtAsOf.stream()
                .collect(Collectors.groupingBy(a -> a.getEmployee().getId()));

        if (workCategoryId != null) {
            Set<UUID> managerIds = new HashSet<>(
                    workCategoryScopeService.engineeringManagerIds(workCategoryId));
            rosterEmployees = rosterEmployees.stream()
                    .filter(employee -> belongsToWorkCategory(
                            employee, workCategoryId, managerIds, periodByEmployee, asOfByEmployee))
                    .toList();
        }

        Map<UUID, String> vpNameByEmId = new HashMap<>();

        return rosterEmployees.stream()
                .filter(employee -> ActiveRosterStatus.isActive(employee.getStatus()))
                .map(employee -> {
                    UUID employeeId = employee.getId();
                    List<Allocation> periodEntities = periodByEmployee.getOrDefault(employeeId, List.of());
                    List<Allocation> asOfEntities = asOfByEmployee.getOrDefault(employeeId, List.of());
                    if (workCategoryId != null) {
                        periodEntities = periodEntities.stream()
                                .filter(allocation -> allocationMatchesWorkCategory(allocation, workCategoryId))
                                .toList();
                        asOfEntities = asOfEntities.stream()
                                .filter(allocation -> allocationMatchesWorkCategory(allocation, workCategoryId))
                                .toList();
                    }
                    List<AllocationResponse> snapshot = asOfEntities.stream()
                            .map(resourceMapper::toResponse)
                            .toList();
                    List<AllocationResponse> period = periodEntities.stream()
                            .map(resourceMapper::toResponse)
                            .toList();
                    int periodAllocated = averageAllocatedPct(periodEntities, rangeStart, rangeEnd);
                    var em = employee.getEngineeringManagerManagement();
                    String vpName = null;
                    if (em != null) {
                        vpName = vpNameByEmId.computeIfAbsent(
                                em.getId(), ignored -> EmployeeRosterRefs.vpNameForManager(em));
                    }
                    return CapacityResponse.builder()
                            .employeeId(employeeId)
                            .employeeName(employee.getFullName())
                            .profilePictureUrl(ProfilePictureStorageService.memberPhotoUrl(
                                    employee.getId(),
                                    employee.getProfilePicture(),
                                    employee.getUpdatedAt()))
                            .departmentName(EmployeeRosterRefs.teamName(employee))
                            .designationName(EmployeeRosterRefs.designationName(employee))
                            .vpName(vpName)
                            .engineeringManagerManagementId(em != null ? em.getId() : null)
                            .engineeringManagerName(EmployeeRosterRefs.engineeringManagerName(employee))
                            .benchStatus(employee.getBenchStatus())
                            .status(employee.getStatus())
                            .totalPercentage(periodAllocated)
                            .availablePercentage(Math.max(0, 100 - periodAllocated))
                            .overAllocated(periodAllocated > 100)
                            .allocations(snapshot)
                            .periodAllocations(period)
                            .build();
                })
                .sorted(capacityOrgComparator())
                .toList();
    }

    /**
     * Average daily allocation load over an inclusive date range.
     * Each day sums overlapping allocation percentages; days with no work count as 0%.
     */
    static int averageAllocatedPct(List<Allocation> allocations, LocalDate rangeStart, LocalDate rangeEnd) {
        if (rangeStart == null || rangeEnd == null || rangeStart.isAfter(rangeEnd)) {
            return 0;
        }
        long dayCount = ChronoUnit.DAYS.between(rangeStart, rangeEnd) + 1;
        if (dayCount <= 0) {
            return 0;
        }
        if (allocations == null || allocations.isEmpty()) {
            return 0;
        }
        long sum = 0;
        for (LocalDate day = rangeStart; !day.isAfter(rangeEnd); day = day.plusDays(1)) {
            int dayPct = 0;
            for (Allocation allocation : allocations) {
                if (coversDay(allocation, day)) {
                    Integer pct = allocation.getPercentage();
                    if (pct != null) {
                        dayPct += pct;
                    }
                }
            }
            sum += dayPct;
        }
        return (int) Math.round(sum / (double) dayCount);
    }

    private static boolean coversDay(Allocation allocation, LocalDate day) {
        LocalDate from = allocation.getFromDate();
        if (from != null && from.isAfter(day)) {
            return false;
        }
        LocalDate to = allocation.getToDate();
        return to == null || !to.isBefore(day);
    }

    private static Comparator<CapacityResponse> capacityOrgComparator() {
        return Comparator
                .comparing((CapacityResponse r) -> sortKey(r.getVpName()))
                .thenComparing(r -> sortKey(r.getEngineeringManagerName()))
                .thenComparing(r -> sortKey(r.getEmployeeName()));
    }

    private static String sortKey(String value) {
        if (value == null || value.isBlank()) {
            return "\uFFFF";
        }
        return value.trim().toLowerCase(Locale.ROOT);
    }

    @Transactional(readOnly = true)
    public List<RosterAllocationResourceResponse> listRosterAllocationResources() {
        if (SecurityUtils.isAdmin() || SecurityUtils.hasOrgWideVisibility()) {
            return employeeRepository.searchRosterMembers(null).stream()
                    .filter(employee -> ActiveRosterStatus.isActive(employee.getStatus()))
                    .map(this::toRosterAllocationResource)
                    .toList();
        }
        return managerTeamService.resolveTeam(SecurityUtils.currentUserId()).stream()
                .filter(employee -> "ACTIVE".equalsIgnoreCase(employee.getStatus()))
                .map(this::toRosterAllocationResource)
                .toList();
    }

    private RosterAllocationResourceResponse toRosterAllocationResource(Employee employee) {
        return RosterAllocationResourceResponse.builder()
                .employeeId(employee.getId())
                .fullName(employee.getFullName())
                .designationName(EmployeeRosterRefs.designationName(employee))
                .teamName(EmployeeRosterRefs.teamName(employee))
                .engineeringManagerName(EmployeeRosterRefs.engineeringManagerName(employee))
                .build();
    }

    private boolean matchesRosterFilters(
            Employee employee,
            String nameFilter,
            String teamFilter,
            String departmentFilter,
            String designationFilter,
            String engineeringManagerFilter) {
        if (nameFilter != null) {
            String haystack = (employee.getFullName()
                    + " " + nullToEmpty(EmployeeRosterRefs.designationName(employee))
                    + " " + nullToEmpty(EmployeeRosterRefs.designationCode(employee))
                    + " " + nullToEmpty(EmployeeRosterRefs.teamName(employee))
                    + " " + nullToEmpty(employee.getEmail())).toLowerCase();
            if (!haystack.contains(nameFilter.toLowerCase())) {
                return false;
            }
        }
        if (teamFilter != null
                && !teamFilter.equalsIgnoreCase(nullToEmpty(EmployeeRosterRefs.teamName(employee)))) {
            return false;
        }
        if (departmentFilter != null
                && !departmentFilter.equalsIgnoreCase(
                        nullToEmpty(EmployeeRosterRefs.engineeringManagerDepartmentName(employee)))) {
            return false;
        }
        if (designationFilter != null
                && !designationFilter.equalsIgnoreCase(nullToEmpty(EmployeeRosterRefs.designationCode(employee)))) {
            return false;
        }
        if (engineeringManagerFilter != null) {
            String em = nullToEmpty(EmployeeRosterRefs.engineeringManagerName(employee)).toLowerCase();
            if (!em.contains(engineeringManagerFilter.toLowerCase())) {
                return false;
            }
        }
        return true;
    }

    private String nullToEmpty(String value) {
        return value != null ? value : "";
    }

    @Transactional
    public AllocationResponse createAllocation(CreateAllocationRequest request) {
        if (!SecurityUtils.isManagerOrAbove()) {
            throw new BusinessException("ACCESS_DENIED", "Only managers can create allocations", 403);
        }

        ResolvedCategories resolved = resolveCategories(request);
        TaskCategory category = resolved.taskCategory();
        boolean nonProject = isNonProjectAllocation(request, category, resolved.workCategory());
        ResolvedTarget target = nonProject
                ? resolveNonProjectTarget(request)
                : resolveTarget(request.getIssueId(), request.getProjectTaskId(), request.getRdIssueTaskId());
        if (target.project() != null) {
            projectService.getProject(target.project().getId());
        }
        WorkCategory workCategory = resolveAllocationWorkCategory(
                resolved.workCategory(), nonProject ? null : target.project());

        Employee employee = employeeRepository.findById(request.getEmployeeId())
                .orElseThrow(() -> new BusinessException("NOT_FOUND", "Employee not found", 404));
        if (!"ACTIVE".equalsIgnoreCase(employee.getStatus())) {
            throw new BusinessException("VALIDATION", "Cannot allocate an inactive employee", 400);
        }
        if (userAuthRepository.existsByEmployeeId(employee.getId())) {
            throw new BusinessException("VALIDATION", "Allocations must target roster employees, not login users", 400);
        }

        if (request.getToDate().isBefore(request.getFromDate())) {
            throw new BusinessException("VALIDATION", "End date must be on or after start date", 400);
        }

        validateEmployeeCapacity(
                employee.getId(),
                request.getFromDate(),
                request.getToDate(),
                request.getPercentage(),
                null);

        Allocation allocation = new Allocation();
        allocation.setId(UUID.randomUUID());
        allocation.setEmployee(employee);
        allocation.setProject(target.project());
        allocation.setIssue(target.issue());
        allocation.setProjectTask(target.projectTask());
        allocation.setRdIssueTask(target.rdIssueTask());
        allocation.setNonProjectTask(target.nonProjectTask());
        allocation.setTaskType(resolveTaskType(request.getTaskTypeId()));
        allocation.setTaskCategory(category);
        allocation.setWorkCategory(workCategory);
        allocation.setRoleOnProject(request.getRoleOnProject());
        allocation.setPercentage(request.getPercentage());
        allocation.setFromDate(request.getFromDate());
        allocation.setToDate(request.getToDate());
        allocation.setBillable(request.getBillable() == null || request.getBillable());

        allocationRepository.save(allocation);
        String targetTitle = ResourceMapper.targetTitle(allocation);
        var projectName = target.project() != null ? target.project().getName() : targetTitle;
        auditLogService.log(SecurityUtils.currentUserId(), "CREATE", "ALLOCATION", allocation.getId(),
                employee.getFirstName() + " → " + targetTitle, null);
        notificationService.notifyEmployee(
                employee.getId(),
                "New allocation: " + targetTitle,
                "You have been allocated " + request.getPercentage() + "% on " + projectName
                        + " from " + request.getFromDate() + ".",
                "ALLOCATION");
        return resourceMapper.toResponse(allocation);
    }

    @Transactional
    public AllocationResponse updateAllocation(UUID id, UpdateAllocationRequest request) {
        if (!SecurityUtils.isManagerOrAbove()) {
            throw new BusinessException("ACCESS_DENIED", "Only managers can update allocations", 403);
        }

        Allocation allocation = allocationRepository.findById(id)
                .orElseThrow(() -> new BusinessException("NOT_FOUND", "Allocation not found", 404));
        if (allocation.getProject() != null) {
            projectService.getProject(allocation.getProject().getId());
        }

        Employee employee = allocation.getEmployee();
        if (employee == null || !"ACTIVE".equalsIgnoreCase(employee.getStatus())) {
            throw new BusinessException("VALIDATION", "Cannot change allocations for an inactive employee", 400);
        }

        if (request.getToDate().isBefore(request.getFromDate())) {
            throw new BusinessException("VALIDATION", "End date must be on or after start date", 400);
        }

        validateEmployeeCapacity(
                allocation.getEmployee().getId(),
                request.getFromDate(),
                request.getToDate(),
                request.getPercentage(),
                id);

        allocation.setRoleOnProject(request.getRoleOnProject());
        allocation.setPercentage(request.getPercentage());
        allocation.setFromDate(request.getFromDate());
        allocation.setToDate(request.getToDate());
        if (request.getBillable() != null) {
            allocation.setBillable(request.getBillable());
        }
        if (request.getTaskTypeId() != null) {
            allocation.setTaskType(resolveTaskType(request.getTaskTypeId()));
        }

        TaskCategory category = request.getTaskCategoryId() != null
                ? resolveTaskCategory(request.getTaskCategoryId())
                : allocation.getTaskCategory();
        if (request.getTaskCategoryId() != null) {
            allocation.setTaskCategory(category);
        }

        WorkCategory requestedWorkCategory = request.getWorkCategoryId() != null
                ? workCategoryRepository.findById(request.getWorkCategoryId())
                        .orElseThrow(() -> new BusinessException("NOT_FOUND", "Functional unit not found", 404))
                : null;

        boolean retargetRequested = request.getIssueId() != null
                || request.getProjectTaskId() != null
                || request.getRdIssueTaskId() != null
                || (request.getNonProjectTaskDescription() != null
                        && !request.getNonProjectTaskDescription().isBlank());

        if (retargetRequested) {
            boolean nonProject = isNonProjectAllocation(
                    request.getIssueId(),
                    request.getProjectTaskId(),
                    request.getRdIssueTaskId(),
                    category,
                    requestedWorkCategory != null ? requestedWorkCategory : allocation.getWorkCategory(),
                    request.getNonProjectTaskDescription());
            ResolvedTarget target = nonProject
                    ? resolveNonProjectTarget(
                            request.getNonProjectTaskDescription(),
                            request.getNonProjectTaskModule(),
                            allocation.getNonProjectTask())
                    : resolveTarget(request.getIssueId(), request.getProjectTaskId(), request.getRdIssueTaskId());
            if (target.project() != null) {
                projectService.getProject(target.project().getId());
            }
            applyTarget(allocation, target);
        }

        WorkCategory selectedWorkCategory = requestedWorkCategory != null
                ? requestedWorkCategory
                : allocation.getWorkCategory();
        if (request.getWorkCategoryId() == null && retargetRequested && allocation.getProject() == null) {
            selectedWorkCategory = null;
        }
        allocation.setWorkCategory(resolveAllocationWorkCategory(selectedWorkCategory, allocation.getProject()));

        allocationRepository.save(allocation);
        auditLogService.log(SecurityUtils.currentUserId(), "UPDATE", "ALLOCATION", id,
                allocation.getEmployee().getFirstName() + " → " + ResourceMapper.targetTitle(allocation), null);
        return resourceMapper.toResponse(allocation);
    }

    @Transactional
    public void deleteAllocation(UUID id) {
        if (!SecurityUtils.isManagerOrAbove()) {
            throw new BusinessException("ACCESS_DENIED", "Only managers can delete allocations", 403);
        }
        Allocation allocation = allocationRepository.findById(id)
                .orElseThrow(() -> new BusinessException("NOT_FOUND", "Allocation not found", 404));
        allocationRepository.delete(allocation);
        auditLogService.log(SecurityUtils.currentUserId(), "DELETE", "ALLOCATION", id, null, null);
    }

    private TaskType resolveTaskType(UUID taskTypeId) {
        if (taskTypeId == null) {
            return null;
        }
        return taskTypeRepository.findById(taskTypeId)
                .orElseThrow(() -> new BusinessException("NOT_FOUND", "Task type not found", 404));
    }

    private TaskCategory resolveTaskCategory(UUID taskCategoryId) {
        if (taskCategoryId == null) {
            return null;
        }
        return taskCategoryRepository.findById(taskCategoryId)
                .orElseThrow(() -> new BusinessException("NOT_FOUND", "Task category not found", 404));
    }

    private ResolvedCategories resolveCategories(CreateAllocationRequest request) {
        WorkCategory workCategory = request.getWorkCategoryId() != null
                ? workCategoryRepository.findById(request.getWorkCategoryId())
                        .orElseThrow(() -> new BusinessException("NOT_FOUND", "Functional unit not found", 404))
                : null;
        TaskCategory taskCategory = null;
        if (request.getTaskCategoryId() != null) {
            taskCategory = taskCategoryRepository.findById(request.getTaskCategoryId()).orElse(null);
            if (taskCategory == null) {
                WorkCategory fromTaskId = workCategoryRepository.findById(request.getTaskCategoryId()).orElse(null);
                if (fromTaskId == null) {
                    throw new BusinessException("NOT_FOUND", "Task category not found", 404);
                }
                if (workCategory == null) {
                    workCategory = fromTaskId;
                }
            }
        }
        return new ResolvedCategories(taskCategory, workCategory);
    }

    private boolean isNonProjectAllocation(
            CreateAllocationRequest request, TaskCategory category, WorkCategory workCategory) {
        return isNonProjectAllocation(
                request.getIssueId(),
                request.getProjectTaskId(),
                request.getRdIssueTaskId(),
                category,
                workCategory,
                request.getNonProjectTaskDescription());
    }

    private boolean isNonProjectAllocation(
            UUID issueId,
            UUID projectTaskId,
            UUID rdIssueTaskId,
            TaskCategory category,
            WorkCategory workCategory,
            String nonProjectTaskDescription) {
        boolean hasProjectTarget = issueId != null || projectTaskId != null || rdIssueTaskId != null;
        if (hasProjectTarget) {
            return false;
        }
        if (TaskCategoryKind.isNonProjectRelated(category)) {
            return true;
        }
        String description = nonProjectTaskDescription != null ? nonProjectTaskDescription.trim() : "";
        return workCategory != null || !description.isEmpty();
    }

    private void applyTarget(Allocation allocation, ResolvedTarget target) {
        allocation.setProject(target.project());
        allocation.setIssue(target.issue());
        allocation.setProjectTask(target.projectTask());
        allocation.setRdIssueTask(target.rdIssueTask());
        allocation.setNonProjectTask(target.nonProjectTask());
    }

    private WorkCategory resolveAllocationWorkCategory(WorkCategory selected, Project project) {
        WorkCategory projectFu = project != null ? project.getWorkCategory() : null;
        if (projectFu != null) {
            if (selected != null && !selected.getId().equals(projectFu.getId())) {
                throw new BusinessException(
                        "VALIDATION", "Project is not in the selected functional unit", 400);
            }
            return projectFu;
        }
        return selected;
    }

    /**
     * Keep an engineer on a functional unit when they are allocated to it, or when they have
     * no allocation in the range and their engineering manager is assigned to that unit.
     */
    private static boolean belongsToWorkCategory(
            Employee employee,
            UUID workCategoryId,
            Set<UUID> managerIds,
            Map<UUID, List<Allocation>> periodByEmployee,
            Map<UUID, List<Allocation>> asOfByEmployee) {
        List<Allocation> period = periodByEmployee.getOrDefault(employee.getId(), List.of());
        if (period.stream().anyMatch(allocation -> allocationMatchesWorkCategory(allocation, workCategoryId))) {
            return true;
        }
        if (!period.isEmpty()) {
            return false;
        }
        List<Allocation> snapshot = asOfByEmployee.getOrDefault(employee.getId(), List.of());
        if (snapshot.stream().anyMatch(allocation -> allocationMatchesWorkCategory(allocation, workCategoryId))) {
            return true;
        }
        var manager = employee.getEngineeringManagerManagement();
        return manager != null && managerIds.contains(manager.getId());
    }

    private static boolean allocationMatchesWorkCategory(Allocation allocation, UUID workCategoryId) {
        if (allocation.getWorkCategory() != null
                && workCategoryId.equals(allocation.getWorkCategory().getId())) {
            return true;
        }
        Project project = allocation.getProject();
        return project != null
                && project.getWorkCategory() != null
                && workCategoryId.equals(project.getWorkCategory().getId());
    }

    private record ResolvedCategories(TaskCategory taskCategory, WorkCategory workCategory) {}

    private List<String> roleCodesForFilter(String roleFilter) {
        if (roleFilter == null || roleFilter.isBlank()) {
            return null;
        }
        return switch (roleFilter.trim().toUpperCase()) {
            case "CEO" -> List.of("CEO");
            case "CXO", "CTO" -> List.of("CXO", "CTO");
            case "VP", "VP_ENG" -> List.of("VP", "VP_ENG");
            case "SR_SEM" -> List.of("SR_SEM");
            case "MANAGER", "SEM" -> List.of("MANAGER", "SEM");
            case "TECH_LEAD" -> List.of("TECH_LEAD");
            case "EMPLOYEE", "SW_ENGINEER" -> List.of("SW_ENGINEER");
            default -> null;
        };
    }

    private void verifyListAccess(UUID projectId, UUID issueId, UUID employeeId) {
        if (issueId != null) {
            RdIssue issue = issueRepository.findById(issueId)
                    .orElseThrow(() -> new BusinessException("NOT_FOUND", "Issue not found", 404));
            projectService.getProject(issue.getProject().getId());
            return;
        }
        if (projectId != null) {
            projectService.getProject(projectId);
            return;
        }
        if (employeeId != null) {
            if (!SecurityUtils.isAdmin() && !SecurityUtils.isManager()
                    && !employeeId.equals(SecurityUtils.currentUserId())) {
                throw new BusinessException("ACCESS_DENIED", "You can only view your own allocations", 403);
            }
            return;
        }
        if (SecurityUtils.isAdmin() || SecurityUtils.isManager()) {
            return;
        }
        throw new BusinessException("ACCESS_DENIED", "Specify projectId, issueId, or employeeId to view allocations", 403);
    }

    private List<UUID> resolveScopedProjectIds(UUID projectId, UUID issueId) {
        if (SecurityUtils.isAdmin() || projectId != null || issueId != null) {
            return null;
        }
        return projectService.getAccessibleProjectIds();
    }

    private List<AllocationResponse> mapAndScope(List<Allocation> allocations, List<UUID> scopedProjectIds) {
        Stream<Allocation> stream = allocations.stream();
        if (scopedProjectIds != null) {
            Set<UUID> allowed = new HashSet<>(scopedProjectIds);
            stream = stream.filter(a -> a.getProject() == null || allowed.contains(a.getProject().getId()));
        }
        return stream.map(resourceMapper::toResponse).toList();
    }

    private void validateEmployeeCapacity(
            UUID employeeId,
            LocalDate fromDate,
            LocalDate toDate,
            int newPercentage,
            UUID excludeAllocationId) {
        LocalDate rangeEnd = toDate != null ? toDate : OPEN_ENDED_RANGE_END;
        List<Allocation> overlapping = allocationRepository.findOverlapping(employeeId, fromDate, rangeEnd).stream()
                .filter(a -> excludeAllocationId == null || !a.getId().equals(excludeAllocationId))
                .toList();
        int existingTotal = overlapping.stream().mapToInt(Allocation::getPercentage).sum();
        int totalWouldBe = existingTotal + newPercentage;
        if (totalWouldBe > 100) {
            List<AllocationOverlapItem> breakdown = overlapping.stream()
                    .map(a -> {
                        var project = a.getProject();
                        var issue = a.getIssue();
                        return AllocationOverlapItem.builder()
                                .allocationId(a.getId())
                                .issueId(issue != null ? issue.getId() : null)
                                .issueTitle(ResourceMapper.targetTitle(a))
                                .projectId(project != null ? project.getId() : null)
                                .projectName(project != null ? project.getName() : ResourceMapper.targetTitle(a))
                                .percentage(a.getPercentage())
                                .fromDate(a.getFromDate())
                                .toDate(a.getToDate())
                                .build();
                    })
                    .toList();
            throw new OverAllocationException(existingTotal, totalWouldBe, breakdown);
        }
    }

    private ResolvedTarget resolveTarget(UUID issueId, UUID projectTaskId, UUID rdIssueTaskId) {
        boolean hasProjectTask = projectTaskId != null;
        boolean hasIssue = issueId != null;
        boolean hasRdTask = rdIssueTaskId != null;
        if (hasProjectTask && (hasIssue || hasRdTask)) {
            throw new BusinessException(
                    "VALIDATION",
                    "Choose either a project-level task or an RD task, not both",
                    400);
        }
        if (!hasProjectTask && !hasIssue && !hasRdTask) {
            throw new BusinessException(
                    "VALIDATION",
                    "Select a project-level task or an RD",
                    400);
        }

        if (hasProjectTask) {
            ProjectTask projectTask = projectTaskRepository.findActiveDetailedById(projectTaskId)
                    .orElseThrow(() -> new BusinessException("NOT_FOUND", "Project task not found", 404));
            return new ResolvedTarget(projectTask.getProject(), null, projectTask, null, null);
        }

        RdIssueTask rdTask = null;
        if (hasRdTask) {
            rdTask = rdIssueTaskRepository.findActiveDetailedById(rdIssueTaskId)
                    .orElseThrow(() -> new BusinessException("NOT_FOUND", "RD task not found", 404));
        }

        RdIssue issue;
        if (hasIssue) {
            issue = issueRepository.findById(issueId)
                    .orElseThrow(() -> new BusinessException("NOT_FOUND", "Issue not found", 404));
            if (rdTask != null && !rdTask.getIssue().getId().equals(issue.getId())) {
                throw new BusinessException("VALIDATION", "RD task does not belong to the selected RD", 400);
            }
        } else {
            issue = rdTask.getIssue();
        }
        return new ResolvedTarget(issue.getProject(), issue, null, rdTask, null);
    }

    private ResolvedTarget resolveNonProjectTarget(CreateAllocationRequest request) {
        if (request.getIssueId() != null || request.getProjectTaskId() != null || request.getRdIssueTaskId() != null) {
            throw new BusinessException(
                    "VALIDATION",
                    "Non-project allocations cannot be linked to a project, RD, or project task",
                    400);
        }
        return resolveNonProjectTarget(
                request.getNonProjectTaskDescription(), request.getNonProjectTaskModule(), null);
    }

    private ResolvedTarget resolveNonProjectTarget(
            String nonProjectTaskDescription, String nonProjectTaskModule, NonProjectTask existing) {
        String description = nonProjectTaskDescription != null ? nonProjectTaskDescription.trim() : "";
        if (description.isEmpty()) {
            throw new BusinessException("VALIDATION", "Task description is required for non-project allocations", 400);
        }
        NonProjectTask task = existing != null ? existing : new NonProjectTask();
        if (task.getId() == null) {
            task.setId(UUID.randomUUID());
        }
        task.setDescription(description);
        String module = nonProjectTaskModule != null ? nonProjectTaskModule.trim() : "";
        task.setModule(module.isEmpty() ? null : module);
        return new ResolvedTarget(null, null, null, null, nonProjectTaskRepository.save(task));
    }

    private record ResolvedTarget(
            Project project,
            RdIssue issue,
            ProjectTask projectTask,
            RdIssueTask rdIssueTask,
            NonProjectTask nonProjectTask) {
    }
}
