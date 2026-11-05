package com.nexuspm.project.dto;

import lombok.Builder;
import lombok.Data;

import java.util.UUID;

@Data
@Builder
public class ProjectMemberRef {
    private UUID id;
    private String name;
}
