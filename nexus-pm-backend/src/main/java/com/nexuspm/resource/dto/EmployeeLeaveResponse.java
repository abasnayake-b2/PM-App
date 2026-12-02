package com.nexuspm.resource.dto;

import lombok.Builder;
import lombok.Data;

import java.time.LocalDate;
import java.util.UUID;

@Data
@Builder
public class EmployeeLeaveResponse {

    private UUID id;
    private UUID employeeId;
    private String employeeName;
    private LocalDate fromDate;
    private LocalDate toDate;
    private String note;
    private UUID leaveTypeId;
    private String leaveTypeName;
}
