package com.nexuspm.lookup.repository;

import com.nexuspm.lookup.entity.DeploymentEngineerRank;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface DeploymentEngineerRankRepository extends JpaRepository<DeploymentEngineerRank, UUID> {

    Optional<DeploymentEngineerRank> findByNameIgnoreCase(String name);

    List<DeploymentEngineerRank> findAllByOrderBySortOrderAscNameAsc();

    Optional<DeploymentEngineerRank> findTopByOrderBySortOrderDesc();
}
