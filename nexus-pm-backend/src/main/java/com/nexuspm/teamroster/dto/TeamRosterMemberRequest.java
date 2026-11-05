package com.nexuspm.teamroster.dto;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Data
public class TeamRosterMemberRequest {
    @NotBlank
    private String fullName;
    private UUID designationId;
    private UUID streamId;
    private UUID engineeringManagerManagementId;
    private UUID workTypeId;
    private UUID countryId;
    private UUID pmRankId;
    private UUID deploymentEngineerRankId;
    private UUID projectCategoryId;
    /** Legacy text fallbacks when IDs are not supplied. */
    private String designationCode;
    private String designation;
    private String teamName;
    private String engineeringManagerName;
    private String workType;
    private String country;
    private String product;
    private String email;
    private String phone;
    private String status;
    private String employmentType;
    private List<UUID> skillIds = new ArrayList<>();
    private BigDecimal totalYearsOfExperience;
    private BigDecimal experienceInDfn;
    /** Inclusive start date of this engineering-manager assignment. Defaults to today. */
    private LocalDate managerAssignmentFromDate;
}
