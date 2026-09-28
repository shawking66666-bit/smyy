package com.tipdm.agentplatform.repository;

import com.tipdm.agentplatform.domain.ResourceStatus;
import com.tipdm.agentplatform.domain.Skill;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import java.util.UUID;

public interface SkillRepository extends JpaRepository<Skill, UUID> {

    Page<Skill> findByNameContainingIgnoreCaseAndStatus(String name, ResourceStatus status, Pageable pageable);

    Page<Skill> findByNameContainingIgnoreCase(String name, Pageable pageable);

    Page<Skill> findByStatus(ResourceStatus status, Pageable pageable);

    Optional<Skill> findByNameIgnoreCase(String name);

    boolean existsByNameIgnoreCase(String name);
}
