package com.nexuspm.lookup.repository;

import com.nexuspm.lookup.entity.PmRank;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PmRankRepository extends JpaRepository<PmRank, UUID> {

    Optional<PmRank> findByNameIgnoreCase(String name);

    List<PmRank> findAllByOrderBySortOrderAscNameAsc();

    Optional<PmRank> findTopByOrderBySortOrderDesc();
}
