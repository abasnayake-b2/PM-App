package com.nexuspm.resource;

import com.nexuspm.lookup.dto.RankOptionResponse;
import com.nexuspm.resource.dto.CreateEmployeeLeaveRequest;
import com.nexuspm.resource.dto.EmployeeLeaveResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/employee-leaves")
@RequiredArgsConstructor
public class EmployeeLeaveController {

    private final EmployeeLeaveService employeeLeaveService;

    @GetMapping("/types")
    @PreAuthorize("isAuthenticated()")
    public List<RankOptionResponse> listTypes() {
        return employeeLeaveService.listTypes();
    }

    @GetMapping
    @PreAuthorize("@perm.can('ALLOCATIONS_VIEW')")
    public List<EmployeeLeaveResponse> list(
            @RequestParam(required = false) UUID employeeId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return employeeLeaveService.list(employeeId, from, to);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("@perm.can('ALLOCATIONS_CREATE')")
    public EmployeeLeaveResponse create(@Valid @RequestBody CreateEmployeeLeaveRequest request) {
        return employeeLeaveService.create(request);
    }

    @PutMapping("/{id}")
    @PreAuthorize("@perm.can('ALLOCATIONS_UPDATE')")
    public EmployeeLeaveResponse update(
            @PathVariable UUID id,
            @Valid @RequestBody CreateEmployeeLeaveRequest request) {
        return employeeLeaveService.update(id, request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("@perm.can('ALLOCATIONS_DELETE')")
    public void delete(@PathVariable UUID id) {
        employeeLeaveService.delete(id);
    }
}
