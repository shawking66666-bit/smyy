package com.tipdm.agentplatform.harness;

import io.agentscope.harness.agent.HarnessAgent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 会话删除前的「在跑 run 停止」：触发该会话的中断并等待 run 收敛。
 *
 * <p><b>为什么需要</b>：删会话（清会话）会删掉状态行，而正在跑的 run 结束时会用 CAS
 * 回写状态（{@code persistAgentStateCas → getVersioned(agent_state)}）——行已被删，
 * 保存必然失败并抛未处理异常（2026-09-11 12:29 实测：清 main-06805831 时该会话仍有
 * 在跑的 run，接口返回 500，日志 {@code Failed to get versioned state}）。
 * 删除前先把 run 停掉，写完最后一份状态再删，语义也更干净。</p>
 *
 * <p>停止用框架的 {@code HarnessAgent.interrupt(userId, sessionId)}：它对该会话触发
 * {@code InterruptControl.trigger(USER)}，运行中的 run 会按中断路径收尾（框架自己负责
 * 落一次状态），因此这里只需等 {@link SessionActivityTracker} 归位即可。</p>
 *
 * <p>停止是尽力而为：等待超时只记 WARN，不阻断删除（用户要删就该删掉）。</p>
 */
public final class SessionRunStopper {

    private static final Logger log = LoggerFactory.getLogger(SessionRunStopper.class);

    /**
     * 等待 run 收敛的轮询间隔与上限。
     *
     * <p>上限原为 3 秒（30×100ms），实测不够：这条链路的 run 常连续调用 shell 工具
     * （AgentTrace 里一串 PRE_ACTING name=execute），单次工具执行就可能跨过几秒，
     * 中途不检查中断标志。3 秒到点后照样 {@code proceeding anyway} 把会话删了，
     * 于是 run 变成**孤儿**继续烧模型，结束时还会用 CAS 把刚删掉的状态行又建回来。
     * 2026-10-09 实测：清 main-3489e58b 时 run 仍在跑，删完 20 秒内另有 107 行推理日志。</p>
     */
    private static final long POLL_INTERVAL_MS = 100;
    private static final int POLL_MAX_ROUNDS = 150;

    /**
     * 每这么多轮补发一次中断。
     *
     * <p>run 卡在长工具里时，第一次 interrupt 可能被吞掉 —— 补发一次让它在下一次
     * 检查点必经。</p>
     */
    private static final int REPEAT_INTERRUPT_ROUNDS = 30;

    private SessionRunStopper() {
    }

    /**
     * 若该会话有在跑的 run，则触发中断并等待其结束。
     *
     * @return 是否确实发出了中断
     */
    public static boolean stopIfRunning(
            HarnessAgent agent,
            SessionActivityTracker tracker,
            String userId,
            String sessionId) {
        if (agent == null || tracker == null || sessionId == null || sessionId.isBlank()) {
            return false;
        }
        if (!tracker.isRunning(sessionId)) {
            return false;
        }
        try {
            agent.interrupt(userId, sessionId);
        } catch (RuntimeException e) {
            log.warn("Stop session run: interrupt failed (session={}): {}", sessionId, e.getMessage());
            return false;
        }
        for (int i = 0; i < POLL_MAX_ROUNDS && tracker.isRunning(sessionId); i++) {
            /* 卡在长工具里时第一次中断可能落空 —— 每 REPEAT_INTERRUPT_ROUNDS 轮补发一次 */
            if (i > 0 && i % REPEAT_INTERRUPT_ROUNDS == 0) {
                try {
                    agent.interrupt(userId, sessionId);
                } catch (RuntimeException e) {
                    log.warn("Stop session run: repeat interrupt failed (session={}): {}",
                            sessionId, e.getMessage());
                }
            }
            try {
                Thread.sleep(POLL_INTERVAL_MS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        if (tracker.isRunning(sessionId)) {
            log.warn("Stop session run: run still active after {}ms (session={}), proceeding anyway",
                    POLL_INTERVAL_MS * POLL_MAX_ROUNDS, sessionId);
        } else {
            log.info("Stop session run: in-flight run interrupted before deleting session={}", sessionId);
        }
        return true;
    }
}
