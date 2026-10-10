package com.tipdm.agentplatform.harness;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.tipdm.agentplatform.config.AutoResumeProperties;
import com.tipdm.agentplatform.service.SessionOwnerService;
import com.tipdm.agentplatform.service.SessionWorkspaceManager;
import io.agentscope.harness.agent.bus.MessageBus;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * 启动清理：把「重启后失去执行者的 in-flight 后台任务」标记为 FAILED，并唤醒受影响会话。
 *
 * <p>两类任务落盘都要处理：</p>
 * <ol>
 *   <li>旧布局 {@code runtimes/{agent}/{session}/agents/{agent}/tasks/{session}.json}
 *       （{@code WorkspaceTaskRepository}，2.0.2 时代）；</li>
 *   <li>2.0.3 的异步工具记录
 *       {@code runtimes/{agent}/.agentscope/bus/async-tools/{session}/call_*.json}
 *       （{@code WorkspaceAsyncToolRegistry}）。2026-09-11 实测：只扫旧布局会漏掉
 *       2.0.3 新会话的在途 {code agent_spawn}，导致父会话永远等不到完成通知。</li>
 * </ol>
 *
 * <p>仅标记 FAILED 还不够——空闲会话没有输入/通知就不会重新拉起。因此对每个受影响
 * 会话额外推送一条 inbox 提示并按会话归属 {@code enqueueWakeup}，复用子代理完成时的
 * 唤醒链路，让父会话自动恢复并按「任务丢失」收敛（重新调度或上报），而不是死等。</p>
 */
@Component
public class StartupStaleTaskCleaner {

    private static final Logger log = LoggerFactory.getLogger(StartupStaleTaskCleaner.class);
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final String MARK_REASON =
            "task lost: platform restarted while this in-flight task was running (no executor)";

    private final SessionWorkspaceManager sessionWorkspaceManager;
    private final SessionOwnerService sessionOwnerService;
    private final MessageBus messageBus;
    private final AutoResumeProperties autoResumeProperties;

    public StartupStaleTaskCleaner(
            SessionWorkspaceManager sessionWorkspaceManager,
            SessionOwnerService sessionOwnerService,
            MessageBus messageBus,
            AutoResumeProperties autoResumeProperties) {
        this.sessionWorkspaceManager = sessionWorkspaceManager;
        this.sessionOwnerService = sessionOwnerService;
        this.messageBus = messageBus;
        this.autoResumeProperties = autoResumeProperties;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void markStaleTasksFailed() {
        Path root = sessionWorkspaceManager.getRuntimesRoot();
        if (!Files.isDirectory(root)) {
            return;
        }
        // 两种布局都要收集"受影响会话"：只标记不通知会让会话重启后一直不动
        // （2026-09-11 实测：旧布局 tasks/*.json 丢失的 agent_send 被标记 FAILED，
        // 但无人唤醒父会话，会话静默等到 L3 看护的 15 分钟兜底）。
        Map<String, String> affectedSessionToAgent = new LinkedHashMap<>(markLegacyTaskFiles(root));
        markStaleAsyncTools(root).forEach(affectedSessionToAgent::putIfAbsent);

        if (affectedSessionToAgent.isEmpty()) {
            log.info("Startup: no stale running tasks found");
            return;
        }
        // 总开关关闭：仍标记丢失任务为 FAILED（纯记账），但不推 task-lost 通知、不唤醒，
        // 受影响会话保持空闲，等用户手动进入时自行发现并处理。
        if (!autoResumeProperties.isEnabled()) {
            log.info("Startup: marked {} stale task(s); auto-resume disabled, "
                    + "skipping task-lost notify/wakeup for {} session(s)",
                    affectedSessionToAgent.size(), affectedSessionToAgent.size());
            return;
        }
        // 通知受影响会话：重置待任务失败 + 触发自动唤醒（复用子代理完成链路）
        for (Map.Entry<String, String> e : affectedSessionToAgent.entrySet()) {
            notifySessionTaskLost(e.getKey(), e.getValue());
        }
    }

    /**
     * 旧布局：runtimes/{agent}/{session}/agents/{agent}/tasks/{session}.json。
     *
     * @return 受影响会话（sessionId → agentId），供调用方推送 task-lost 通知 + 唤醒
     */
    Map<String, String> markLegacyTaskFiles(Path root) {
        Map<String, String> affected = new LinkedHashMap<>();
        List<Path> files = new ArrayList<>();
        try (Stream<Path> walk = Files.walk(root, 6)) {
            walk.filter(Files::isRegularFile)
                    .filter(p -> p.getFileName().toString().endsWith(".json"))
                    // 用「直接父目录名 == tasks」判断布局，不用 contains("/tasks/")：
                    // 后者绑死 '/' 分隔符，Windows 下（\tasks\）永远匹配不上，
                    // 旧布局任务会一个都清不掉、也不会产生受影响会话通知。
                    .filter(p -> {
                        Path parent = p.getParent();
                        return parent != null && "tasks".equals(parent.getFileName().toString());
                    })
                    .forEach(files::add);
        } catch (IOException e) {
            log.warn("Legacy task sweep failed: {}", e.getMessage());
            return affected;
        }
        int marked = 0;
        for (Path f : files) {
            if (markIfRunning(f)) {
                marked++;
                // 路径前两段即 agentId / sessionId（与 async-tools 布局一致）
                Path rel = root.relativize(f);
                if (rel.getNameCount() >= 2) {
                    affected.putIfAbsent(rel.getName(1).toString(), rel.getName(0).toString());
                }
            }
        }
        if (marked > 0) {
            log.warn("Startup: marked {} legacy in-flight task(s) as FAILED (lost executor on restart)", marked);
        }
        return affected;
    }

    /**
     * 2.0.3 异步工具布局：runtimes/{agent}/.agentscope/bus/async-tools/{session}/*.json。
     * 返回 会话ID → agentId 的映射，供唤醒使用。
     */
    Map<String, String> markStaleAsyncTools(Path root) {
        Map<String, String> affected = new LinkedHashMap<>();
        try (Stream<Path> walk = Files.walk(root, 4)) {
            walk.filter(Files::isDirectory)
                    .filter(p -> p.endsWith(".agentscope/bus/async-tools"))
                    .forEach(dir -> {
                        String agentId = root.relativize(dir).getNameCount() > 0
                                ? root.relativize(dir).getName(0).toString() : null;
                        try (Stream<Path> files = Files.walk(dir, 2)) {
                            files.filter(Files::isRegularFile)
                                    .filter(p -> p.getFileName().toString().endsWith(".json"))
                                    .forEach(f -> {
                                        String sessionId = f.getParent() == null
                                                ? null : f.getParent().getFileName().toString();
                                        if (sessionId == null || sessionId.isBlank()
                                                || agentId == null || agentId.isBlank()) {
                                            return;
                                        }
                                        if (markIfRunning(f)) {
                                            log.warn("Startup: marked stale async tool record as FAILED: "
                                                    + "session={}, file={}",
                                                    sessionId, f.getFileName());
                                            affected.putIfAbsent(sessionId, agentId);
                                        }
                                    });
                        } catch (IOException ex) {
                            log.debug("ignore async-tools subdir {}: {}", dir, ex.getMessage());
                        }
                    });
        } catch (IOException e) {
            log.warn("Async-tool sweep failed: {}", e.getMessage());
        }
        return affected;
    }

    private boolean markIfRunning(Path file) {
        try {
            JsonNode node = MAPPER.readTree(Files.readString(file, StandardCharsets.UTF_8));
            boolean[] changed = {false};
            fix(node, changed);
            if (changed[0]) {
                Files.writeString(file, MAPPER.writerWithDefaultPrettyPrinter()
                        .writeValueAsString(node), StandardCharsets.UTF_8);
                return true;
            }
        } catch (IOException e) {
            log.debug("Stale task scan skip {}: {}", file, e.getMessage());
        }
        return false;
    }

    /** 递归：仅处理带 taskId 且 status=RUNNING 的对象节点。 */
    private void fix(JsonNode node, boolean[] changed) {
        if (node == null || node.isNull()) {
            return;
        }
        if (node.isArray()) {
            for (JsonNode child : node) {
                fix(child, changed);
            }
            return;
        }
        if (node.isObject()) {
            ObjectNode obj = (ObjectNode) node;
            if ("RUNNING".equals(obj.path("status").asText())) {
                obj.put("status", "FAILED");
                if (!obj.has("lastError")) {
                    obj.put("lastError", MARK_REASON);
                }
                changed[0] = true;
            }
            obj.fields().forEachRemaining(e -> fix(e.getValue(), changed));
        }
    }

    /**
     * 向受影响会话推送「后台任务因重启丢失」提示，并按会话归属触发 wakeup，
     * 使空闲父会话自动恢复。归属解析与 InboxWatchdogWakeupService 一致：
     * 父 agent 优先（给定 agentId 已知），owner 为空时由 wakeup 落库解析回填。
     */
    void notifySessionTaskLost(String sessionId, String agentId) {
        String userId = sessionOwnerService.owner(agentId, sessionId).orElse("");
        String hintContent = "<system-notification>平台发生重启：本会话存在一个在途后台任务"
                + "（agent_spawn）已丢失执行者，任务状态已被标记为 "
                + "FAILED（task lost: platform restarted）。该任务不是成功结束，"
                + "请按失败处理：若对应产出尚未就绪请重新调度，或按流程上报主编。"
                + "</system-notification>";
        Map<String, Object> payload = Map.of(
                "type", "hint",
                "id", UUID.randomUUID().toString().replace("-", ""),
                "hint", hintContent,
                "source", "subagent_task");
        try {
            messageBus.inboxPush(sessionId, payload).subscribe();
            messageBus.enqueueWakeup(userId, sessionId, agentId).subscribe();
            log.warn("Startup: pushed task-lost notification + wakeup for session={} agent={} user={}",
                    sessionId, agentId, userId.isEmpty() ? "(blank)" : userId);
        } catch (RuntimeException e) {
            log.warn("Startup: failed to notify session {} about lost task: {}",
                    sessionId, e.getMessage());
        }
    }
}
