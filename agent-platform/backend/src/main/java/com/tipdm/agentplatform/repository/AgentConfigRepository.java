package com.tipdm.agentplatform.repository;

import com.tipdm.agentplatform.domain.AgentConfig;
import com.tipdm.agentplatform.domain.AgentStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface AgentConfigRepository extends JpaRepository<AgentConfig, UUID> {

    Page<AgentConfig> findByNameContainingIgnoreCase(String name, Pageable pageable);

    List<AgentConfig> findByStatus(AgentStatus status);
}
