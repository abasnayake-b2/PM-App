package com.nexuspm.lookup;

import com.nexuspm.lookup.dto.RankOptionResponse;
import com.nexuspm.lookup.repository.DeploymentEngineerRankRepository;
import com.nexuspm.lookup.repository.PmRankRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequiredArgsConstructor
public class RankLookupController {

    private final PmRankRepository pmRankRepository;
    private final DeploymentEngineerRankRepository deploymentEngineerRankRepository;

    @GetMapping("/pm-ranks")
    @PreAuthorize("isAuthenticated()")
    public List<RankOptionResponse> listPmRanks() {
        return pmRankRepository.findAllByOrderBySortOrderAscNameAsc().stream()
                .map(rank -> toResponse(rank.getId(), rank.getName(), rank.getSortOrder()))
                .toList();
    }

    @GetMapping("/deployment-engineer-ranks")
    @PreAuthorize("isAuthenticated()")
    public List<RankOptionResponse> listDeploymentEngineerRanks() {
        return deploymentEngineerRankRepository.findAllByOrderBySortOrderAscNameAsc().stream()
                .map(rank -> toResponse(rank.getId(), rank.getName(), rank.getSortOrder()))
                .toList();
    }

    private static RankOptionResponse toResponse(java.util.UUID id, String name, Integer sortOrder) {
        return RankOptionResponse.builder().id(id).name(name).sortOrder(sortOrder).build();
    }
}
