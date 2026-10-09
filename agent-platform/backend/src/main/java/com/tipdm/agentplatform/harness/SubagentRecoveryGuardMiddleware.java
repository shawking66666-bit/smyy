package com.tipdm.agentplatform.harness;

import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.middleware.MiddlewareBase;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.state.ToolContextState;
import io.agentscope.core.state.VersionedState;
import java.util.Map;
import java.util.function.Function;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import reactor.core.publisher.Flux;

/**
 * 子会话孤儿工具调用修复守卫：父智能体即将 {@code agent_send} 进一个<b>已存在</b>的子会话之前，
 * 先把这个子会话里「已发出、无结果」的 pending 工具调用补成中断结果，使它能被续跑。
 *
 * <p><b>背景（2026-09-30 实测）</b>：子智能体跑到 {@code steps} 上限被框架强制中断时，最后那条
 * <b>未执行</b>的工具调用会以 {@code "state":"pending"} 留在子会话状态里（该消息的
 * {@code agentscope_generate_reason} 为 {@code MAX_ITERATIONS}），框架<b>不会</b>为它补结果。
 * 而 {@code enablePendingToolRecovery} 平台只给<b>父</b>智能体开了（{@code SubagentDeclaration}
 * 没有对应字段），于是父编排下一次 {@code agent_send} 重进该子会话时，框架前置校验直接抛
 * {@code IllegalStateException: Pending tool calls exist without results} —— 整轮产出作废，
 * 只能换新会话从零重做（实测形态：S1 子智能体 50 回合只落盘一个交付件就被掐断，
 * {@code truth/*} 与 {@code analysis_result.json} 全缺，重派即全损）。</p>
 *
 * <p>{@link SubagentSessionMaintenance} 能修这种状态，但它<b>只在启动时 + 每天 04:30 跑</b>
 * （且跳过 {@code isRunning} 的会话），而"子会话刚被中断"到"父编排立刻 {@code agent_send} 回来"
 * 之间只隔几十秒 —— 巡检救不了这段窗口。本守卫把同一套修复搬到<b>调用点</b>上。</p>
 *
 * <p><b>只拦 {@code agent_send}，不拦 {@code agent_spawn}</b>：{@code agent_spawn} 的参数里没有
 * 会话 id，且 spawn registry 条目是在 spawn 执行过程中才写入的，执行前无法得知目标；
 * 但框架的 {@code persistSession} 默认为 {@code false}（平台也未开启），所以 spawn 永远落在
 * <b>新</b>会话上 —— 新会话没有历史，不可能带孤儿调用，不需要预修复。</p>
 *
 * <p><b>为什么 {@code implements MiddlewareBase} 而非 {@code HarnessRuntimeMiddleware}</b>：
 * {@code HarnessAgent.Builder.filterCopyableMiddlewares} 只把后者复制进子智能体。本守卫只需要
 * 在父智能体上生效；实现前者即可不被复制下去（子智能体也没有 {@code agent_send} 工具）。</p>
 *
 * <p><b>为什么写状态必须走 {@code saveIfVersion}</b>：{@code ReActAgent.activateSlotForContext}
 * 每次调用都会从 store 读一次状态，但<b>版本号与内存缓存一致时会直接复用缓存</b>
 * （{@code stateCache} / {@code slotVersions}）。普通 {@code save} 不涨版本号，改完会被缓存盖掉、
 * 修复静默失效。走 CAS 才会让缓存版本失配、逼框架用新读到的状态 —— 这也是框架自己
 * {@code persistAgentStateCas} 的写法。</p>
 *
 * <p>守卫是<b>尽力而为</b>：读不到状态、解析不出目标、CAS 失败一律放行并记日志，
 * 绝不因为修复失败而挡住正常工具调用（同 {@link HitlRecoveryGuardMiddleware} 的口径）。
 * 另有一道保险：{@code isRunning} 的子会话一律不动 —— 它状态里的 {@code tool_use} 是
 * <b>正在执行</b>的，补结果会污染一次健康的运行。</p>
 */
public class SubagentRecoveryGuardMiddleware implements MiddlewareBase {

    private static final Logger log = LoggerFactory.getLogger(SubagentRecoveryGuardMiddleware.class);

    private static final String STATE_KEY = "agent_state";

    /** 唯一会把父会话带进「已存在的子会话」的工具。 */
    static final String AGENT_SEND_TOOL = "agent_send";

    /** 参数名，对应框架 {@code AgentSpawnTool.agentSend} 的 {@code @ToolParam}（两者互斥）。 */
    static final String ARG_AGENT_KEY = "agent_key";
    static final String ARG_LABEL = "label";

    private final SessionActivityTracker activityTracker;

    public SubagentRecoveryGuardMiddleware(SessionActivityTracker activityTracker) {
        this.activityTracker = activityTracker;
    }

    @Override
    public Flux<AgentEvent> onActing(
            Agent agent,
            RuntimeContext ctx,
            ActingInput input,
            Function<ActingInput, Flux<AgentEvent>> next) {
        try {
            repairSendTargets(agent, ctx, input);
        } catch (RuntimeException e) {
            log.warn("[SubagentRecoveryGuard] 预修复跳过（不影响本次工具调用）: {}", e.toString());
        }
        return next.apply(input);
    }

    /** 本轮若有 {@code agent_send}，逐个把它的目标子会话修干净；没有就直接返回。 */
    private void repairSendTargets(Agent agent, RuntimeContext ctx, ActingInput input) {
        if (input == null || input.toolCalls() == null || input.toolCalls().isEmpty()) {
            return;
        }
        if (input.toolCalls().stream().noneMatch(use -> AGENT_SEND_TOOL.equals(use.getName()))) {
            return;
        }
        String userId = ctx != null ? ctx.getUserId() : null;
        String parentSessionId = ctx != null ? ctx.getSessionId() : null;
        if (userId == null || userId.isBlank() || parentSessionId == null || parentSessionId.isBlank()) {
            return;
        }
        AgentStateStore store = HitlRecoveryGuardMiddleware.resolveStateStore(agent);
        if (store == null) {
            return;
        }
        AgentState parentState = store.get(userId, parentSessionId, STATE_KEY, AgentState.class).orElse(null);
        if (parentState == null) {
            return;
        }
        ToolContextState toolContext = parentState.getToolContext();
        Map<String, ToolContextState.SpawnEntry> registry =
                toolContext == null ? null : toolContext.getSpawnRegistry();
        if (registry == null || registry.isEmpty()) {
            return;
        }
        for (ToolUseBlock use : input.toolCalls()) {
            if (!AGENT_SEND_TOOL.equals(use.getName())) {
                continue;
            }
            String childSessionId = resolveChildSessionId(registry, use);
            if (childSessionId == null
                    || !childSessionId.startsWith(SubagentSessionMaintenance.SUB_SESSION_PREFIX)) {
                log.debug("[SubagentRecoveryGuard] 解析不出 agent_send 的目标子会话，放行: args={}",
                        use.getInput());
                continue;
            }
            repair(store, userId, childSessionId);
        }
    }

    /**
     * 由 {@code agent_send} 的参数解析目标子会话 id。
     *
     * <p>与框架 {@code AgentSpawnTool.agentSend} 的解析顺序一致：{@code agent_key} 命中 registry 的
     * key；否则用 {@code label} 大小写不敏感匹配（对应框架的 {@code tryResolveLabelFromState}）。
     * 两者都拿不到就返回 {@code null}（交给框架自己报参数错误）。
     */
    static String resolveChildSessionId(
            Map<String, ToolContextState.SpawnEntry> registry, ToolUseBlock use) {
        Map<String, Object> args = use.getInput();
        if (args == null) {
            return null;
        }
        String agentKey = asText(args.get(ARG_AGENT_KEY));
        if (agentKey != null) {
            ToolContextState.SpawnEntry entry = registry.get(agentKey);
            return entry == null ? null : entry.sessionId();
        }
        String label = asText(args.get(ARG_LABEL));
        if (label != null) {
            return registry.values().stream()
                    .filter(e -> e != null && label.equalsIgnoreCase(asText(e.label())))
                    .map(ToolContextState.SpawnEntry::sessionId)
                    .filter(id -> id != null && !id.isBlank())
                    .findFirst()
                    .orElse(null);
        }
        return null;
    }

    /** 修一个子会话：CAS 写回，版本号失配则等下轮 {@code agent_send} 再来。包级可见以便单测直接验。 */
    void repair(AgentStateStore store, String userId, String childSessionId) {
        if (activityTracker != null && activityTracker.isRunning(childSessionId)) {
            return; // 在跑的一律不动
        }
        VersionedState<AgentState> versioned =
                store.getVersioned(userId, childSessionId, STATE_KEY, AgentState.class);
        if (versioned == null || !versioned.isPresent()) {
            return;
        }
        SubagentSessionMaintenance.Repair repair =
                SubagentSessionMaintenance.planRepair(versioned.value());
        if (repair == null) {
            return;
        }
        if (store.supportsVersioning()) {
            store.saveIfVersion(userId, childSessionId, STATE_KEY, repair.state(), versioned.version());
        } else {
            store.save(userId, childSessionId, STATE_KEY, repair.state());
        }
        log.warn("[SubagentRecoveryGuard] 父即将 agent_send，已修复子会话 {} 的 {} 个 pending 工具调用"
                        + "（中断遗留，ids={}）—— 不修的话框架会抛 "
                        + "'Pending tool calls exist without results'",
                childSessionId, repair.count(), repair.pendingIds());
    }

    private static String asText(Object value) {
        if (value == null) {
            return null;
        }
        String text = String.valueOf(value).trim();
        return text.isEmpty() ? null : text;
    }
}
