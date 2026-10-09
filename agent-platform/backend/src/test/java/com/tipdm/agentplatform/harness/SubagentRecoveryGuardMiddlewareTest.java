package com.tipdm.agentplatform.harness;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.state.State;
import io.agentscope.core.state.ToolContextState;
import io.agentscope.core.state.VersionedState;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Test;

/**
 * 子会话孤儿工具调用修复守卫的回归。
 *
 * <p>事故背景（2026-09-30）：子智能体撞 {@code steps} 上限被中断，最后那条未执行的工具调用
 * 以 {@code state=pending} 留在子会话状态里；父编排随后 {@code agent_send} 重进该子会话，
 * 框架前置校验抛 {@code Pending tool calls exist without results}，整轮产出作废。
 * 守卫要在 {@code agent_send} 执行前把它补好。</p>
 *
 * <p>这里覆盖两处最容易写错的地方：<b>参数解析</b>（{@code agent_key} / {@code label} 两条分支，
 * 均按框架 {@code AgentSpawnTool.agentSend} 的口径）与 <b>修复写入</b>（含 {@code isRunning} 那道保险）。</p>
 */
class SubagentRecoveryGuardMiddlewareTest {

    private static final String USER = "user-1";
    private static final String CHILD = "sub-0c9ac607-631f-4c32-bba2-2579688c8356";

    private static ToolUseBlock use(String id, String name) {
        return new ToolUseBlock(id, name, Map.of(), Map.of());
    }

    private static ToolUseBlock sendWith(Map<String, Object> args) {
        return new ToolUseBlock("c-send", SubagentRecoveryGuardMiddleware.AGENT_SEND_TOOL, args, Map.of());
    }

    private static ToolResultBlock result(String id, ToolResultState state) {
        return ToolResultBlock.builder()
                .id(id)
                .name("grep_files")
                .output(TextBlock.builder().text("ok").build())
                .state(state)
                .build();
    }

    private static Msg assistantWith(ContentBlock... blocks) {
        return Msg.builderForRole(MsgRole.ASSISTANT).content(List.of(blocks)).build();
    }

    private static Msg toolWith(ContentBlock... blocks) {
        return Msg.builderForRole(MsgRole.TOOL).content(List.of(blocks)).build();
    }

    private static ToolContextState.SpawnEntry entry(String key, String agentId, String label) {
        return new ToolContextState.SpawnEntry(key, agentId, CHILD, label, 1);
    }

    private static Map<String, ToolContextState.SpawnEntry> registry(
            ToolContextState.SpawnEntry... entries) {
        Map<String, ToolContextState.SpawnEntry> map = new LinkedHashMap<>();
        for (ToolContextState.SpawnEntry e : entries) {
            map.put(e.key(), e);
        }
        return map;
    }

    // ---------- 参数解析 ----------

    @Test
    void resolvesTargetByAgentKey() {
        var reg = registry(entry("agent:题目解析智能体:af4bd866", "题目解析智能体", "S1-parse"));
        assertEquals(CHILD, SubagentRecoveryGuardMiddleware.resolveChildSessionId(
                reg, sendWith(Map.of("agent_key", "agent:题目解析智能体:af4bd866"))));
    }

    /** label 分支按框架 tryResolveLabelFromState 的口径大小写不敏感。 */
    @Test
    void resolvesTargetByLabelIgnoringCase() {
        var reg = registry(entry("agent:题目解析智能体:af4bd866", "题目解析智能体", "S1-parse"));
        assertEquals(CHILD, SubagentRecoveryGuardMiddleware.resolveChildSessionId(
                reg, sendWith(Map.of("label", "s1-PARSE"))));
    }

    @Test
    void agentKeyWinsOverLabel() {
        var reg = registry(
                entry("agent:A:1", "A", "L1"),
                new ToolContextState.SpawnEntry("agent:B:2", "B", "sub-other", "L2", 1));
        assertEquals(CHILD, SubagentRecoveryGuardMiddleware.resolveChildSessionId(
                reg, sendWith(Map.of("agent_key", "agent:A:1", "label", "L2"))));
    }

    @Test
    void unknownKeyOrLabelOrEmptyArgsReturnsNull() {
        var reg = registry(entry("agent:A:1", "A", "L1"));
        assertNull(SubagentRecoveryGuardMiddleware.resolveChildSessionId(
                reg, sendWith(Map.of("agent_key", "agent:nope"))));
        assertNull(SubagentRecoveryGuardMiddleware.resolveChildSessionId(
                reg, sendWith(Map.of("label", "nope"))));
        assertNull(SubagentRecoveryGuardMiddleware.resolveChildSessionId(
                reg, sendWith(Map.of("message", "只带了 message"))));
        assertNull(SubagentRecoveryGuardMiddleware.resolveChildSessionId(reg, use("c1", "agent_send")));
    }

    // ---------- 修复写入 ----------

    /** 有孤儿调用 → 补中断结果并写回，写回后不再有 pending。 */
    @Test
    void repairsPendingToolCallInChildSession() {
        MemoryStore store = new MemoryStore();
        store.seed(childStateWithOrphan());

        new SubagentRecoveryGuardMiddleware(new SessionActivityTracker()).repair(store, USER, CHILD);

        AgentState saved = store.saved.get(CHILD);
        assertNotNull(saved, "修复后必须写回子会话状态");
        assertTrue(SubagentSessionMaintenance.pendingToolCalls(saved.getContext()).isEmpty(),
                "写回后不应再留下 pending 工具调用");
        List<ToolResultBlock> results = saved.getContext().get(saved.getContext().size() - 1)
                .getContentBlocks(ToolResultBlock.class);
        assertEquals(1, results.size());
        assertEquals("call_orphan", results.get(0).getId());
        assertEquals(ToolResultState.ERROR, results.get(0).getState());
    }

    /** 没有任何 pending → 不写库（幂等，避免每次 agent_send 都白写一遍大状态）。 */
    @Test
    void leavesHealthySessionUntouched() {
        MemoryStore store = new MemoryStore();
        store.seed(AgentState.builder()
                .sessionId(CHILD)
                .userId(USER)
                .context(List.of(
                        assistantWith(use("c1", "execute")),
                        toolWith(result("c1", ToolResultState.SUCCESS))))
                .build());

        new SubagentRecoveryGuardMiddleware(new SessionActivityTracker()).repair(store, USER, CHILD);

        assertTrue(store.saved.isEmpty(), "无 pending 时不应写库");
    }

    /** 正在跑的子会话一律不动：它状态里的 tool_use 是正在执行的，补结果会污染健康运行。 */
    @Test
    void skipsRunningChildSession() {
        MemoryStore store = new MemoryStore();
        store.seed(childStateWithOrphan());
        SessionActivityTracker tracker = new SessionActivityTracker();
        tracker.begin(CHILD);

        new SubagentRecoveryGuardMiddleware(tracker).repair(store, USER, CHILD);

        assertTrue(store.saved.isEmpty(), "在跑的子会话不应被改动");
    }

    private static AgentState childStateWithOrphan() {
        return AgentState.builder()
                .sessionId(CHILD)
                .userId(USER)
                .context(List.of(
                        assistantWith(use("c1", "read_file")),
                        toolWith(result("c1", ToolResultState.SUCCESS)),
                        // 撞上限那一刻留下的孤儿：已发出、无结果（实测 state=pending）
                        assistantWith(use("call_orphan", "grep_files"))))
                .build();
    }

    /** 最小内存版 store：只支撑本测试用到的 get / getVersioned / save。 */
    private static final class MemoryStore implements AgentStateStore {

        private final Map<String, AgentState> states = new LinkedHashMap<>();
        private final Map<String, AgentState> saved = new LinkedHashMap<>();

        void seed(AgentState state) {
            states.put(state.getSessionId(), state);
        }

        @Override
        public void save(String userId, String sessionId, String key, State state) {
            saved.put(sessionId, (AgentState) state);
            states.put(sessionId, (AgentState) state);
        }

        @Override
        public void save(String userId, String sessionId, String key, List<? extends State> states) {
            for (State s : states) {
                save(userId, sessionId, key, s);
            }
        }

        @Override
        public <T extends State> VersionedState<T> getVersioned(
                String userId, String sessionId, String key, Class<T> type) {
            T value = type.cast(states.get(sessionId));
            return new VersionedState<>(value, 1L);
        }

        @Override
        public <T extends State> Optional<T> get(String userId, String sessionId, String key, Class<T> type) {
            return Optional.ofNullable(type.cast(states.get(sessionId)));
        }

        @Override
        public <T extends State> List<T> getList(String userId, String sessionId, String key, Class<T> type) {
            return List.of();
        }

        @Override
        public boolean exists(String userId, String sessionId) {
            return states.containsKey(sessionId);
        }

        @Override
        public void delete(String userId, String sessionId) {
            states.remove(sessionId);
        }

        @Override
        public Set<String> listSessionIds(String userId) {
            return Set.copyOf(new ArrayList<>(states.keySet()));
        }
    }
}
