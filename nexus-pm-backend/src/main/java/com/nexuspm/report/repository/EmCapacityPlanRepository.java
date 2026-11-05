package com.nexuspm.report.repository;

import com.nexuspm.report.entity.EmCapacityPlan;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;
import java.util.UUID;

public interface EmCapacityPlanRepository extends JpaRepository<EmCapacityPlan, UUID> {

    Optional<EmCapacityPlan> findByEngineeringManager_Id(UUID emManagementId);

    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM EmCapacityPlan p WHERE p.engineeringManager.id = :managementId")
    void deleteByEngineeringManagerId(@Param("managementId") UUID managementId);
}
