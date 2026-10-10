package com.tipdm.agentplatform.harness;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tipdm.agentplatform.config.AutoResumeProperties;
import com.tipdm.agentplatform.service.SessionOwnerService;
import io.agentscope.harness.agent.bus.MessageBus;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import reactor.core.publisher.Mono;

/**
 * 启动清理器回归：2.0.3 的 async-tools 布局可被扫描、RUNNING 被标记 FAILED、
 * 受影响会话收到任务丢失通知并触发 wakeup。
 */
class StartupStaleTaskCleanerTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    @TempDir
    Path temp;

    private StartupStaleTaskCleaner cleaner(
            SessionOwnerService owner, MessageBus bus) {
        return new StartupStaleTaskCleaner(null, owner, bus, new AutoResumeProperties());
    }

    @Test
    void marksStaleAsyncToolRecordFailed() throws Exception {
        // runtimes/{agent}/.agentscope/bus/async-tools/{session}/call_x.json
        Path record = temp.resolve("agent-1/.agentscope/bus/async-tools/sess-1/call_x.json");
        Files.createDirectories(record.getParent());
        MAPPER.writeValue(record.toFile(), Map.of(
                "id", "call_x", "status", "RUNNING", "sessionId", "sess-1", "toolName", "agent_spawn"));

        SessionOwnerService owner = mock(SessionOwnerService.class);
        MessageBus bus = mock(MessageBus.class);
        when(bus.inboxPush(any(), any())).thenReturn(Mono.empty());
        when(bus.enqueueWakeup(any(), any(), any())).thenReturn(Mono.empty());
        when(owner.owner("agent-1", "sess-1")).thenReturn(Optional.of("user-1"));

        Map<String, String> affected = cleaner(owner, bus).markStaleAsyncTools(temp);

        assertEquals("agent-1", affected.get("sess-1"));
        // 记录已被改写为 FAILED
        Map<?, ?> updated = MAPPER.readValue(record.toFile(), Map.class);
        assertEquals("FAILED", updated.get("status"));
        assertTrue(String.valueOf(updated.get("lastError")).contains("restarted"));
    }

    /**
     * 回归（2026-09-11）：旧布局（{@code tasks/*.json}）里丢失的在途任务，除了标记 FAILED，
     * 还必须收集受影响会话——否则父会话重启后无人唤醒，静默等到 L3 看护的 15 分钟兜底
     * （实测：agent_send 的旧布局记录被标记 FAILED，会话一直不动）。
     */
    @Test
    void marksLegacyTaskFileAndReturnsAffectedSession() throws Exception {
        // runtimes/{agent}/{session}/agents/{subagent}/tasks/{session}.json
        Path record = temp.resolve("agent-1/sess-1/agents/目录生成智能体/tasks/sess-1.json");
        Files.createDirectories(record.getParent());
        MAPPER.writeValue(record.toFile(), Map.of(
                "id", "task-1", "status", "RUNNING", "sessionId", "sess-1", "toolName", "agent_spawn"));

        Map<String, String> affected = cleaner(mock(SessionOwnerService.class), mock(MessageBus.class))
                .markLegacyTaskFiles(temp);

        assertEquals("agent-1", affected.get("sess-1"));
        Map<?, ?> updated = MAPPER.readValue(record.toFile(), Map.class);
        assertEquals("FAILED", updated.get("status"));
    }

    @Test
    void notifySessionTaskLostPushesHintAndWakeup() {
        SessionOwnerService owner = mock(SessionOwnerService.class);
        MessageBus bus = mock(MessageBus.class);
        when(bus.inboxPush(any(), any())).thenReturn(Mono.empty());
        when(bus.enqueueWakeup(any(), any(), any())).thenReturn(Mono.empty());
        when(owner.owner("agent-1", "sess-1")).thenReturn(Optional.of("user-1"));

        cleaner(owner, bus).notifySessionTaskLost("sess-1", "agent-1");

        verify(bus).inboxPush(eq("sess-1"), any());
        verify(bus).enqueueWakeup("user-1", "sess-1", "agent-1");
    }
}