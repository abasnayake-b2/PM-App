package com.nexuspm.project.repository;

import com.nexuspm.project.entity.ProjectDeploymentEngineerLink;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface ProjectDeploymentEngineerLinkRepository extends JpaRepository<ProjectDeploymentEngineerLink, UUID> {

    @Query("""
            SELECT l FROM ProjectDeploymentEngineerLink l
            JOIN FETCH l.employee e
            LEFT JOIN FETCH e.deploymentEngineerRank
            WHERE l.project.id = :projectId
            """)
    List<ProjectDeploymentEngineerLink> findByProjectId(@Param("projectId") UUID projectId);

    @Query("""
            SELECT l FROM ProjectDeploymentEngineerLink l
            JOIN FETCH l.employee e
            LEFT JOIN FETCH e.deploymentEngineerRank
            WHERE l.project.id IN :projectIds
            """)
    List<ProjectDeploymentEngineerLink> findByProjectIdIn(@Param("projectIds") Collection<UUID> projectIds);

    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM ProjectDeploymentEngineerLink l WHERE l.project.id = :projectId")
    void deleteByProjectId(@Param("projectId") UUID projectId);

    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM ProjectDeploymentEngineerLink l WHERE l.employee.id IN :employeeIds")
    void deleteByEmployeeIdIn(@Param("employeeIds") List<UUID> employeeIds);
}
