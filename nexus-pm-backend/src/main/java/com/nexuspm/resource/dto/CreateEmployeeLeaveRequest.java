package com.nexuspm.resource.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.time.LocalDate;
import java.util.UUID;

@Data
public class CreateEmployeeLeaveRequest {

    @NotNull
    private UUID employeeId;

    @NotNull
    private LocalDate fromDate;

    @NotNull
    private LocalDate toDate;

    @Size(max = 200)
    private String note;

    private UUID leaveTypeId;
}
