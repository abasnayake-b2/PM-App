package com.nexuspm.resource.repository;

import com.nexuspm.resource.entity.EmployeeLeave;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface EmployeeLeaveRepository extends JpaRepository<EmployeeLeave, UUID> {

    @Query("""
            SELECT l FROM EmployeeLeave l
            JOIN FETCH l.employee e
            LEFT JOIN FETCH l.leaveType
            WHERE (:employeeId IS NULL OR e.id = :employeeId)
              AND (:from IS NULL OR l.toDate >= :from)
              AND (:to IS NULL OR l.fromDate <= :to)
            ORDER BY l.fromDate, e.firstName, e.lastName
            """)
    List<EmployeeLeave> search(
            @Param("employeeId") UUID employeeId,
            @Param("from") LocalDate from,
            @Param("to") LocalDate to);

    @Query("""
            SELECT COUNT(l) > 0 FROM EmployeeLeave l
            WHERE l.employee.id = :employeeId
              AND l.fromDate <= :toDate
              AND l.toDate >= :fromDate
            """)
    boolean existsOverlapping(
            @Param("employeeId") UUID employeeId,
            @Param("fromDate") LocalDate fromDate,
            @Param("toDate") LocalDate toDate);

    @Query("""
            SELECT COUNT(l) > 0 FROM EmployeeLeave l
            WHERE l.employee.id = :employeeId
              AND l.id <> :excludeId
              AND l.fromDate <= :toDate
              AND l.toDate >= :fromDate
            """)
    boolean existsOverlappingExcluding(
            @Param("employeeId") UUID employeeId,
            @Param("fromDate") LocalDate fromDate,
            @Param("toDate") LocalDate toDate,
            @Param("excludeId") UUID excludeId);

    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM EmployeeLeave l WHERE l.employee.id IN :employeeIds")
    void deleteByEmployeeIdIn(@Param("employeeIds") Collection<UUID> employeeIds);
}
