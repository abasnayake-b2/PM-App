package com.nexuspm.resource;

import com.nexuspm.lookup.dto.RankOptionResponse;
import com.nexuspm.lookup.entity.LeaveType;
import com.nexuspm.lookup.repository.LeaveTypeRepository;
import com.nexuspm.resource.dto.CreateEmployeeLeaveRequest;
import com.nexuspm.resource.dto.EmployeeLeaveResponse;
import com.nexuspm.resource.entity.EmployeeLeave;
import com.nexuspm.resource.repository.EmployeeLeaveRepository;
import com.nexuspm.shared.exception.BusinessException;
import com.nexuspm.user.entity.Employee;
import com.nexuspm.user.repository.EmployeeRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class EmployeeLeaveService {

    private final EmployeeLeaveRepository employeeLeaveRepository;
    private final EmployeeRepository employeeRepository;
    private final LeaveTypeRepository leaveTypeRepository;

    @Transactional(readOnly = true)
    public List<RankOptionResponse> listTypes() {
        return leaveTypeRepository.findAllByOrderBySortOrderAscNameAsc().stream()
                .map(type -> RankOptionResponse.builder()
                        .id(type.getId())
                        .name(type.getName())
                        .sortOrder(type.getSortOrder())
                        .build())
                .toList();
    }

    @Transactional(readOnly = true)
    public List<EmployeeLeaveResponse> list(UUID employeeId, LocalDate from, LocalDate to) {
        return employeeLeaveRepository.search(employeeId, from, to).stream()
                .map(this::toResponse)
                .toList();
    }

    @Transactional
    public EmployeeLeaveResponse create(CreateEmployeeLeaveRequest request) {
        if (request.getToDate().isBefore(request.getFromDate())) {
            throw new BusinessException("VALIDATION", "Leave end date is before the start date", 400);
        }
        Employee employee = employeeRepository.findById(request.getEmployeeId())
                .orElseThrow(() -> new BusinessException("NOT_FOUND", "Employee not found", 404));
        if (!"ACTIVE".equalsIgnoreCase(employee.getStatus())) {
            throw new BusinessException("VALIDATION", "Leave can only be added for active employees", 400);
        }
        if (employeeLeaveRepository.existsOverlapping(
                employee.getId(), request.getFromDate(), request.getToDate())) {
            throw new BusinessException(
                    "VALIDATION",
                    "This employee already has leave covering those dates",
                    400);
        }
        EmployeeLeave leave = new EmployeeLeave();
        leave.setId(UUID.randomUUID());
        leave.setEmployee(employee);
        leave.setFromDate(request.getFromDate());
        leave.setToDate(request.getToDate());
        applyNoteAndType(leave, request);
        return toResponse(employeeLeaveRepository.save(leave));
    }

    @Transactional
    public EmployeeLeaveResponse update(UUID id, CreateEmployeeLeaveRequest request) {
        EmployeeLeave leave = employeeLeaveRepository.findById(id)
                .orElseThrow(() -> new BusinessException("NOT_FOUND", "Leave not found", 404));
        if (request.getToDate().isBefore(request.getFromDate())) {
            throw new BusinessException("VALIDATION", "Leave end date is before the start date", 400);
        }
        Employee employee = employeeRepository.findById(request.getEmployeeId())
                .orElseThrow(() -> new BusinessException("NOT_FOUND", "Employee not found", 404));
        if (!"ACTIVE".equalsIgnoreCase(employee.getStatus())) {
            throw new BusinessException("VALIDATION", "Leave can only be added for active employees", 400);
        }
        if (employeeLeaveRepository.existsOverlappingExcluding(
                employee.getId(), request.getFromDate(), request.getToDate(), id)) {
            throw new BusinessException(
                    "VALIDATION",
                    "This employee already has leave covering those dates",
                    400);
        }
        leave.setEmployee(employee);
        leave.setFromDate(request.getFromDate());
        leave.setToDate(request.getToDate());
        applyNoteAndType(leave, request);
        return toResponse(employeeLeaveRepository.save(leave));
    }

    @Transactional
    public void delete(UUID id) {
        if (!employeeLeaveRepository.existsById(id)) {
            throw new BusinessException("NOT_FOUND", "Leave not found", 404);
        }
        employeeLeaveRepository.deleteById(id);
    }

    private void applyNoteAndType(EmployeeLeave leave, CreateEmployeeLeaveRequest request) {
        String note = request.getNote() == null ? null : request.getNote().trim();
        leave.setNote(note == null || note.isEmpty() ? null : note);
        if (request.getLeaveTypeId() == null) {
            leave.setLeaveType(null);
            return;
        }
        LeaveType type = leaveTypeRepository.findById(request.getLeaveTypeId())
                .orElseThrow(() -> new BusinessException("NOT_FOUND", "Leave type not found", 404));
        leave.setLeaveType(type);
    }

    private EmployeeLeaveResponse toResponse(EmployeeLeave leave) {
        Employee employee = leave.getEmployee();
        LeaveType type = leave.getLeaveType();
        return EmployeeLeaveResponse.builder()
                .id(leave.getId())
                .employeeId(employee.getId())
                .employeeName(employee.getFullName())
                .fromDate(leave.getFromDate())
                .toDate(leave.getToDate())
                .note(leave.getNote())
                .leaveTypeId(type != null ? type.getId() : null)
                .leaveTypeName(type != null ? type.getName() : null)
                .build();
    }
}
