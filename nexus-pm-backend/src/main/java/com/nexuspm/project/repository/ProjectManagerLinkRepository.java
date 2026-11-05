package com.nexuspm.project.repository;

import com.nexuspm.project.entity.ProjectManagerLink;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface ProjectManagerLinkRepository extends JpaRepository<ProjectManagerLink, UUID> {

    @Query("""
            SELECT l FROM ProjectManagerLink l
            JOIN FETCH l.employee e
            LEFT JOIN FETCH e.pmRank
            WHERE l.project.id = :projectId
            """)
    List<ProjectManagerLink> findByProjectId(@Param("projectId") UUID projectId);

    @Query("""
            SELECT l FROM ProjectManagerLink l
            JOIN FETCH l.employee e
            LEFT JOIN FETCH e.pmRank
            WHERE l.project.id IN :projectIds
            """)
    List<ProjectManagerLink> findByProjectIdIn(@Param("projectIds") Collection<UUID> projectIds);

    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM ProjectManagerLink l WHERE l.project.id = :projectId")
    void deleteByProjectId(@Param("projectId") UUID projectId);

    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM ProjectManagerLink l WHERE l.employee.id IN :employeeIds")
    void deleteByEmployeeIdIn(@Param("employeeIds") List<UUID> employeeIds);
}
