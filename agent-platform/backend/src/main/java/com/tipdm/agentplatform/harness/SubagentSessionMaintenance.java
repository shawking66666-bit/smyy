package com.tipdm.agentplatform.harness;

import com.tipdm.agentplatform.domain.AgentSessionOwner;
import com.tipdm.agentplatform.service.AgentAssemblyService;
import com.tipdm.agentplatform.service.SessionOwnerService;
import com.tipdm.agentplatform.service.SessionWorkspaceManager;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.harness.agent.HarnessAgent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 子智能体会话维护（启动时 + 每日一次）。
 *
 * <p>做两件事，都只针对 {@code sub-*} 会话（父会话一律不碰）：</p>
 *
 * <ol>
 *   <li><b>修复被中断遗留的 pending 工具调用</b>：sub 会话在「工具调用已发出、结果未落」
 *       时被进程重启/杀掉打断，上下文里就留下没有结果的 {@code tool_use}。框架对这种情况
 *       有两条路——{@code enablePendingToolRecovery} 开着就自动补一条中断结果，没开就直接抛
 *       {@code IllegalStateException: Pending tool calls exist without results}。平台只给
 *       <b>父</b> agent 开了该开关（{@code SubagentDeclaration} 也没有对应字段传下去），
 *       于是子智能体重进即硬失败：重启后父会话重放它那个未完成的 {@code agent_spawn} 时会
 *       重新进入<b>同一个</b> sub 会话，这一抛就把已有产出全部作废（2026-09-11 实测
 *       {@code AgentSpawnTool: agent execution failed: agentId=资料准备智能体}）。
 *       这里补上与框架同文案的中断结果，让它能像父会话一样自行续跑。</li>
 *   <li><b>回收孤儿 sub 会话</b>：每次 spawn 落到新的 sub id，被放弃的会话连同状态行与
 *       工作区一起堆积（实测一次巡检就有数十个）。超过保留期的 sub 会话不可能再被重进，
 *       连状态行带 {@code runtimes/{agentId}/sub-*} 目录一并删除。</li>
 * </ol>
 *
 * <p>安全边界：正在跑的会话（{@link SessionActivityTracker}）一律不处理；本轮刚修好的
 * 会话不回收；解析不出最后活动时间的会话不回收（保守）。</p>
 */
@Component
public class SubagentSessionMaintenance {

    private static final Logger log = LoggerFactory.getLogger(SubagentSessionMaintenance.class);

    static final String SUB_SESSION_PREFIX = "sub-";

    /** 与框架 {@code enablePendingToolRecovery} 自动补的文案例一致，让子智能体行为与父会话相同。 */
    static final String INTERRUPTED_RESULT_TEXT =
            "[ERROR] Previous tool execution failed or was interrupted";

    private static final String STATE_KEY = "agent_state";

    private final AgentAssemblyService assemblyService;
    private final SessionOwnerService sessionOwnerService;
    private final SessionWorkspaceManager sessionWorkspaceManager;
    private final SessionActivityTracker activityTracker;
    private final int retentionDays;

    public SubagentSessionMaintenance(
            AgentAssemblyService assemblyService,
            SessionOwnerService sessionOwnerService,
            SessionWorkspaceManager sessionWorkspaceManager,
            SessionActivityTracker activityTracker,
            @Value("${agent-platform.subagent-retention-days:7}") int retentionDays) {
        this.assemblyService = assemblyService;
        this.sessionOwnerService = sessionOwnerService;
        this.sessionWorkspaceManager = sessionWorkspaceManager;
        this.activityTracker = activityTracker;
        this.retentionDays = retentionDays;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onStartup() {
        sweep();
    }

    /** 长驻进程也要定期回收（默认每天 04:30，可用 agent-platform.subagent-maintenance-cron 调整）。 */
    @Scheduled(cron = "${agent-platform.subagent-maintenance-cron:0 30 4 * * *}")
    public void onSchedule() {
        sweep();
    }

    void sweep() {
        List<AgentSessionOwner> owners;
        try {
            owners = sessionOwnerService.all();
        } catch (RuntimeException e) {
            log.warn("Subagent maintenance: cannot list session owners: {}", e.getMessage());
            return;
        }
        Set<String> handled = new HashSet<>();
        Map<String, HarnessAgent> agents = new HashMap<>();
        int scanned = 0;
        int repaired = 0;
        int reaped = 0;
        for (AgentSessionOwner owner : owners) {
            String agentId = owner.getAgentId();
            String userId = owner.getUserId();
            if (agentId == null || userId == null || agentId.isBlank() || userId.isBlank()) {
                continue;
            }
            // 同一 (agentId, userId) 只需枚举一次（归属表每个会话一行）
            if (!handled.add(agentId + "|" + userId)) {
                continue;
            }
            HarnessAgent agent = agents.computeIfAbsent(agentId, assemblyService::requireAssembledById);
            if (agent == null) {
                continue;
            }
            AgentStateStore store = agent.getStateStore();
            Set<String> sessionIds;
            try {
                sessionIds = store.listSessionIds(userId);
            } catch (RuntimeException e) {
                log.warn("Subagent maintenance: list sessions failed (agent={}, user={}): {}",
                        agentId, userId, e.getMessage());
                continue;
            }
            for (String sessionId : sessionIds) {
                if (sessionId == null || !sessionId.startsWith(SUB_SESSION_PREFIX)) {
                    continue;
                }
                if (activityTracker.isRunning(sessionId)) {
                    continue; // 在跑的一律不动
                }
                scanned++;
                AgentState state = store.get(userId, sessionId, STATE_KEY, AgentState.class).orElse(null);
                if (state == null) {
                    continue;
                }
                Repair repair = planRepair(state);
                if (repair != null) {
                    try {
                        store.save(userId, sessionId, STATE_KEY, repair.state());
                        repaired += repair.count();
                        log.warn("Subagent maintenance: repaired {} pending tool call(s) in {} "
                                        + "(interrupted by a restart; ids={})",
                                repair.count(), sessionId, repair.pendingIds());
                    } catch (RuntimeException e) {
                        log.warn("Subagent maintenance: repair failed for {}: {}", sessionId, e.getMessage());
                    }
                    continue; // 刚修好的会话本轮不回收
                }
                if (isExpired(state, retentionDays, Instant.now())) {
                    if (reap(agentId, userId, sessionId, store)) {
                        reaped++;
                    }
                }
            }
        }
        if (scanned > 0) {
            log.info("Subagent maintenance: scanned {} sub session(s), repaired {} pending call(s), "
                    + "reaped {} orphan session(s) (retention={}d)", scanned, repaired, reaped, retentionDays);
        } else {
            log.debug("Subagent maintenance: no sub agent session found");
        }
    }

    /** 删除孤儿 sub 会话：工作区（含 harness 会话目录与 inbox 队列）+ 状态行。 */
    private boolean reap(String agentId, String userId, String sessionId, AgentStateStore store) {
        // 先删目录再删状态行：子会话血缘取自状态里的 spawn registry，状态一删就查不到血缘
        // （对当前"子智能体不再派发"的用法两者等价，顺序保持与 clearSession 一致以防嵌套派发）。
        try {
            sessionWorkspaceManager.deleteSessionDir(agentId, userId, sessionId);
        } catch (RuntimeException e) {
            log.warn("Subagent maintenance: delete workspace failed for {}: {}", sessionId, e.getMessage());
        }
        try {
            store.delete(userId, sessionId);
        } catch (RuntimeException e) {
            log.warn("Subagent maintenance: delete state failed for {}: {}", sessionId, e.getMessage());
            return false;
        }
        log.warn("Subagent maintenance: reaped orphan subagent session {} (agent={}, user={})",
                sessionId, agentId, userId);
        return true;
    }

    /** 修复方案：无 pending 调用时返回 {@code null}（幂等：没有变更就不写库）。 */
    record Repair(AgentState state, int count, List<String> pendingIds) {
    }

    static Repair planRepair(AgentState state) {
        List<Msg> context = state.getContext() == null ? List.of() : state.getContext();
        List<ToolUseBlock> pending = pendingToolCalls(context);
        if (pending.isEmpty()) {
            return null;
        }
        List<ContentBlock> results = new ArrayList<>(pending.size());
        List<String> ids = new ArrayList<>(pending.size());
        for (ToolUseBlock use : pending) {
            ids.add(use.getId());
            results.add(ToolResultBlock.builder()
                    .id(use.getId())
                    .name(use.getName())
                    .output(TextBlock.builder().text(INTERRUPTED_RESULT_TEXT).build())
                    .state(ToolResultState.ERROR)
                    .build());
        }
        // 补一条 TOOL 消息承载全部中断结果；时间戳沿用最后一条消息，避免把"最后活动时间"
        // 推到当前时刻（那会让孤儿判定失效、也会污染转录排序）。
        String timestamp = context.isEmpty() ? null : context.get(context.size() - 1).getTimestamp();
        Msg.Builder builder = Msg.builderForRole(MsgRole.TOOL).content(results);
        if (timestamp != null && !timestamp.isBlank()) {
            builder.timestamp(timestamp);
        }
        List<Msg> patched = new ArrayList<>(context.size() + 1);
        patched.addAll(context);
        patched.add(builder.build());

        AgentState rebuilt = AgentState.builder()
                .sessionId(state.getSessionId())
                .userId(state.getUserId())
                .summary(state.getSummary())
                .context(patched)
                .replyId(state.getReplyId())
                .curIter(state.getCurIter())
                .shutdownInterrupted(state.isShutdownInterrupted())
                .permissionContext(state.getPermissionContext())
                .toolContext(state.getToolContext())
                .tasksContext(state.getTasksContext())
                .planModeContext(state.getPlanModeContext())
                .build();
        return new Repair(rebuilt, pending.size(), ids);
    }

    /** 没有对应 {@code tool_result} 的工具调用（判据与框架的前置校验一致：只看有没有结果）。 */
    static List<ToolUseBlock> pendingToolCalls(List<Msg> context) {
        Set<String> withResult = new HashSet<>();
        List<ToolUseBlock> uses = new ArrayList<>();
        for (Msg msg : context) {
            for (ToolResultBlock result : msg.getContentBlocks(ToolResultBlock.class)) {
                if (result.getId() != null) {
                    withResult.add(result.getId());
                }
            }
            for (ToolUseBlock use : msg.getContentBlocks(ToolUseBlock.class)) {
                if (use.getId() != null) {
                    uses.add(use);
                }
            }
        }
        List<ToolUseBlock> pending = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (ToolUseBlock use : uses) {
            if (!withResult.contains(use.getId()) && seen.add(use.getId())) {
                pending.add(use);
            }
        }
        return pending;
    }

    /** 孤儿判定：最后活动时间早于保留期。解析不出时间则不回收（保守）。 */
    static boolean isExpired(AgentState state, int retentionDays, Instant now) {
        Instant last = lastActivity(state);
        if (last == null) {
            return false;
        }
        return last.isBefore(now.minus(Duration.ofDays(Math.max(0, retentionDays))));
    }

    /** 上下文里最后一条可解析时间戳的消息时间；无则 {@code null}。 */
    static Instant lastActivity(AgentState state) {
        List<Msg> context = state.getContext() == null ? List.of() : state.getContext();
        for (int i = context.size() - 1; i >= 0; i--) {
            Instant ts = parseTimestamp(context.get(i).getTimestamp());
            if (ts != null) {
                return ts;
            }
        }
        return null;
    }

    /** 框架写入的时间戳形如 {@code 2026-09-11 12:34:13.010}（也可能是 ISO），两种都容错。 */
    static Instant parseTimestamp(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String v = value.trim();
        try {
            return Instant.parse(v);
        } catch (DateTimeParseException ignored) {
            // fall through
        }
        try {
            return LocalDateTime.parse(v.replace(' ', 'T')).atZone(java.time.ZoneId.systemDefault()).toInstant();
        } catch (DateTimeParseException e) {
            return null;
        }
    }
}
