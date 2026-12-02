package com.nexuspm.lookup.repository;

import com.nexuspm.lookup.entity.LeaveType;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface LeaveTypeRepository extends JpaRepository<LeaveType, UUID> {

    Optional<LeaveType> findByNameIgnoreCase(String name);

    List<LeaveType> findAllByOrderBySortOrderAscNameAsc();

    Optional<LeaveType> findTopByOrderBySortOrderDesc();
}
