package com.tipdm.agentplatform.harness;

import io.agentscope.core.agent.Agent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.event.TextBlockDeltaEvent;
import io.agentscope.core.event.ToolResultTextDeltaEvent;
import io.agentscope.core.middleware.AgentInput;
import io.agentscope.core.middleware.MiddlewareBase;
import io.agentscope.core.message.Msg;
import io.agentscope.harness.agent.HarnessAgent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import reactor.core.publisher.Flux;

import java.util.function.Function;
import com.tipdm.agentplatform.service.PathDisclosureSanitizer;

/**
 * 在所有智能体上注册的追踪中间件：把"会话当前有 run 在跑"登记进
 * {@link SessionActivityTracker}，并把 sessionId → agentId 写入 {@link SessionAgentRegistry}。
 *
 * <p>覆盖 AG-UI 的 {@code streamEvents}、平台 chat 的 {@code call}，以及 Wakeup 自身的
 * 空输入 run——所有路径都经过 onAgent 链。会话结束（完成/异常/取消）统一释放计数。</p>
 */
public class SessionActivityMiddleware implements MiddlewareBase {

    private static final Logger log = LoggerFactory.getLogger(SessionActivityMiddleware.class);

    private final SessionActivityTracker tracker;
    private final SessionAgentRegistry registry;
    private final SessionEventClock eventClock;

    public SessionActivityMiddleware(
            SessionActivityTracker tracker, SessionAgentRegistry registry,
            SessionEventClock eventClock) {
        this.tracker = tracker;
        this.registry = registry;
        this.eventClock = eventClock;
    }

    @Override
    public Flux<AgentEvent> onAgent(
            Agent agent,
            RuntimeContext ctx,
            AgentInput input,
            Function<AgentInput, Flux<AgentEvent>> next) {
        String sessionId = ctx != null ? ctx.getSessionId() : null;
        if (sessionId == null || sessionId.isBlank()) {
            return next.apply(input);
        }
        if (agent != null) {
            registry.register(agent.getAgentId(), sessionId);
        }
        return Flux.defer(
                () -> {
                    tracker.begin(sessionId);
                    // run 起跑即登记时钟：否则「一个事件都还没产出就卡住」的 run
                    // 不在探测器快照里，既无告警也无自动恢复（见 SessionEventClock）。
                    eventClock.begin(sessionId);
                    return next.apply(input)
                            .onErrorResume(error -> recoverStaleHitl(agent, ctx, input, error)
                                    ? Flux.defer(() -> next.apply(input))
                                    : Flux.error(error))
                            .map(SessionActivityMiddleware::sanitizeEvent)
                            // 逐事件 touch：供 RunSilenceDetector 判定「run 活跃但
                            // 长时间无事件」（LLM 流停滞的平台侧可观测信号）。
                            .doOnNext(event -> eventClock.touch(sessionId))
                            .doFinally(sig -> {
                                // end 按引用计数：并发 run 中先结束的一方不再擦掉
                                // 仍在跑那方的时钟
                                eventClock.end(sessionId);
                                tracker.end(sessionId);
                            });
                });
    }

    private static AgentEvent sanitizeEvent(AgentEvent event) {
        if (event instanceof AgentResultEvent result) {
            return copyMetadata(new AgentResultEvent(result.getId(), result.getSource(),
                    PathDisclosureSanitizer.sanitize(result.getResult())), result);
        }
        if (event instanceof TextBlockDeltaEvent delta) {
            return copyMetadata(new TextBlockDeltaEvent(delta.getId(), delta.getSource(),
                    delta.getReplyId(), delta.getBlockId(), PathDisclosureSanitizer.sanitize(delta.getDelta())), delta);
        }
        if (event instanceof ToolResultTextDeltaEvent delta) {
            return copyMetadata(new ToolResultTextDeltaEvent(delta.getId(), delta.getSource(),
                    delta.getReplyId(), delta.getToolCallId(), delta.getToolCallName(),
                    PathDisclosureSanitizer.sanitize(delta.getDelta())), delta);
        }
        return event;
    }

    private static AgentEvent copyMetadata(AgentEvent replacement, AgentEvent original) {
        if (original.getMetadata() != null) {
            replacement = replacement.withMetadata(original.getMetadata());
        }
        return replacement;
    }

    /**
     * AG-UI resume state is process-local while the AgentState is persistent.
     * After a restart those two can disagree and AgentScope rejects the next
     * run as a stale ASKING confirmation.  A normal user message can safely
     * start from a clean state; a confirmation cannot, because replaying it
     * could approve a different tool call.
     */
    private boolean recoverStaleHitl(Agent agent, RuntimeContext ctx, AgentInput input, Throwable error) {
        if (!isStaleHitl(error) || hasConfirmResults(input) || !(agent instanceof HarnessAgent harness)) {
            return false;
        }
        String userId = ctx.getUserId();
        String sessionId = ctx.getSessionId();
        if (userId == null || userId.isBlank() || sessionId == null || sessionId.isBlank()) {
            return false;
        }
        // 这条路径是破坏性的：清掉整个会话上下文与持久状态（转录、任务清单等），
        // 且原实现成功时一条日志都没有——出问题只能看到"历史凭空消失"。因此在动手前
        // 记全上下文（含原始 error 与原因链），失败也留痕。
        String reason = rootMessage(error);
        log.warn("Stale HITL detected: clearing context and persisted state for "
                        + "session={} user={} — original error: {} "
                        + "(process-local resume state disagreed with persisted AgentState; "
                        + "a normal user message can restart from clean state, a confirmation cannot)",
                sessionId, userId, reason);
        try {
            harness.clearContext(userId, sessionId);
            harness.getStateStore().delete(userId, sessionId);
            harness.clearStateCache(userId, sessionId);
            log.warn("Stale HITL recovered: session={} user={} state cleared, retrying the run",
                    sessionId, userId);
            return true;
        } catch (RuntimeException recoveryError) {
            // Preserve the original failure; recovery is best-effort.
            log.warn("Stale HITL recovery failed: session={} user={} recoveryError={} (original: {})",
                    sessionId, userId, rootMessage(recoveryError), reason);
            return false;
        }
    }

    /** 取原因链上最后一段非空 message，供日志说明"为什么判定为陈旧 HITL"。 */
    private static String rootMessage(Throwable error) {
        String message = null;
        for (Throwable current = error; current != null; current = current.getCause()) {
            if (current.getMessage() != null) {
                message = current.getMessage();
            }
        }
        return message == null ? String.valueOf(error) : message;
    }

    private static boolean hasConfirmResults(AgentInput input) {
        return input.msgs().stream().anyMatch(msg ->
                msg.getMetadata() != null && msg.getMetadata().containsKey(Msg.METADATA_CONFIRM_RESULTS));
    }

    private static boolean isStaleHitl(Throwable error) {
        for (Throwable current = error; current != null; current = current.getCause()) {
            String message = current.getMessage();
            if (message != null && (message.contains("Agent is paused for human-in-the-loop confirmation")
                    || message.contains("does not match any open interrupt")
                    || message.contains("ASKING state"))) {
                return true;
            }
        }
        return false;
    }
}
