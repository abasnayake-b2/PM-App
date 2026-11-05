package com.nexuspm.teamroster.repository;

import com.nexuspm.teamroster.entity.TeamImportBatch;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TeamImportBatchRepository extends JpaRepository<TeamImportBatch, UUID> {

    Optional<TeamImportBatch> findTopByManagementCountGreaterThanOrderByCreatedAtDesc(int managementCount);

    Optional<TeamImportBatch> findTopByMemberCountGreaterThanOrderByCreatedAtDesc(int memberCount);

    @Modifying(flushAutomatically = true)
    @Query("UPDATE TeamImportBatch b SET b.importedBy = NULL WHERE b.importedBy.id IN :employeeIds")
    void clearImportedByEmployeeIds(@Param("employeeIds") List<UUID> employeeIds);
}
