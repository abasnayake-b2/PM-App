package com.nexuspm.lookup.repository;

import com.nexuspm.lookup.entity.ProjectCategory;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ProjectCategoryRepository extends JpaRepository<ProjectCategory, UUID> {

    Optional<ProjectCategory> findByNameIgnoreCase(String name);

    List<ProjectCategory> findAllByOrderBySortOrderAscNameAsc();

    Optional<ProjectCategory> findTopByOrderBySortOrderDesc();
}
