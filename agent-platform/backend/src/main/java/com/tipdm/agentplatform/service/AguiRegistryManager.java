package com.tipdm.agentplatform.service;

import io.agentscope.core.agui.registry.AguiAgentRegistry;
import com.tipdm.agentplatform.domain.AgentConfig;
import com.tipdm.agentplatform.domain.AgentStatus;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.UUID;

@Service
public class AguiRegistryManager {

    private static final Logger log = LoggerFactory.getLogger(AguiRegistryManager.class);

    private final AguiAgentRegistry registry;
    private final AgentAssemblyService assemblyService;

    public AguiRegistryManager(AguiAgentRegistry registry, AgentAssemblyService assemblyService) {
        this.registry = registry;
        this.assemblyService = assemblyService;
    }

    /**
     * 注册 Agent（仅当状态为 Active）
     */
    public void register(AgentConfig config) {
        if (config == null) {
            return;
        }
        String agentId = config.getId().toString();
        if (config.getStatus() == AgentStatus.active) {
            try {
                // 防止重复注册：先移除旧的
                registry.unregister(agentId);
                // 注册工厂：每次请求时调用 assemble（利用其内部缓存）
                registry.registerFactory(agentId, () -> assemblyService.assemble(config));
                log.info("AG-UI registered agent: {} ({})", config.getName(), agentId);
            } catch (Exception e) {
                log.warn("Failed to register agent {} to AG-UI: {}", agentId, e.getMessage());
            }
        } else {
            unregister(config.getId());
        }
    }

    /**
     * 注销 Agent
     */
    public void unregister(UUID agentId) {
        if (agentId == null) {
            return;
        }
        String id = agentId.toString();
        try {
            registry.unregister(id);
            log.info("AG-UI unregistered agent: {}", id);
        } catch (Exception e) {
            log.debug("Agent {} unregister skipped (not found)", id);
        }
    }

    /**
     * 刷新 Agent（先注销再按当前状态注册）
     */
    public void refresh(AgentConfig config) {
        if (config == null) {
            return;
        }
        unregister(config.getId());
        register(config);
    }
}
