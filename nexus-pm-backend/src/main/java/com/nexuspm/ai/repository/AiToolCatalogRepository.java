package com.nexuspm.ai.repository;

import com.nexuspm.ai.entity.AiToolCatalogEntry;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AiToolCatalogRepository extends JpaRepository<AiToolCatalogEntry, UUID> {

    List<AiToolCatalogEntry> findAllByOrderBySortOrderAscDisplayNameAsc();

    Optional<AiToolCatalogEntry> findByToolKey(String toolKey);

    boolean existsByToolKey(String toolKey);

    @Modifying(flushAutomatically = true)
    @Query("UPDATE AiToolCatalogEntry e SET e.updatedBy = NULL WHERE e.updatedBy IN :employeeIds")
    void clearUpdatedByEmployeeIds(@Param("employeeIds") List<UUID> employeeIds);
}
