package com.nexuspm.lookup.dto;

import lombok.Builder;
import lombok.Data;

import java.util.UUID;

@Data
@Builder
public class RankOptionResponse {
    private UUID id;
    private String name;
    private Integer sortOrder;
}
