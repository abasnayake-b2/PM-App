package com.nexuspm.resource.dto;

import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
public class AllocationImportResult {
    private int updated;
    private int created;
    private int unchanged;
    private int skipped;
    private List<String> errors;
}
