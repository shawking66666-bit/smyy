package com.tipdm.agentplatform.harness;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import io.agentscope.harness.agent.HarnessAgent;
import org.junit.jupiter.api.Test;

/**
 * 删会话前的「停止在跑 run」回归。
 *
 * <p>事故背景（2026-09-11 12:29 实测）：清会话删掉状态行后，仍在跑的 run 结束时会用
 * CAS 回写状态（{@code getVersioned(agent_state)}）→ 行已删 → 未处理异常、接口 500
 * {@code Failed to get versioned state}。</p>
 */
class SessionRunStopperTest {

    private static final String USER = "user-1";
    private static final String SESSION = "main-1";

    @Test
    void stopIfRunning_interruptsAndWaitsUntilIdle() {
        SessionActivityTracker tracker = new SessionActivityTracker();
        tracker.begin(SESSION); // run 在跑
        HarnessAgent agent = mock(HarnessAgent.class);
        // 中断触发后 run 很快收尾
        doAnswer(inv -> {
            tracker.end(SESSION);
            return null;
        }).when(agent).interrupt(anyString(), anyString());

        assertTrue(SessionRunStopper.stopIfRunning(agent, tracker, USER, SESSION));
        verify(agent).interrupt(USER, SESSION);
        assertFalse(tracker.isRunning(SESSION));
    }

    @Test
    void stopIfRunning_noRunningRun_doesNotInterrupt() {
        SessionActivityTracker tracker = new SessionActivityTracker();
        HarnessAgent agent = mock(HarnessAgent.class);

        assertFalse(SessionRunStopper.stopIfRunning(agent, tracker, USER, SESSION));
        verify(agent, never()).interrupt(anyString(), anyString());
    }

    /** 中断本身报错时不得抛出：删会话是用户意图，停止只是尽力而为。 */
    @Test
    void stopIfRunning_interruptFailure_isSwallowed() {
        SessionActivityTracker tracker = new SessionActivityTracker();
        tracker.begin(SESSION);
        HarnessAgent agent = mock(HarnessAgent.class);
        doThrow(new IllegalStateException("no active run")).when(agent).interrupt(anyString(), anyString());

        assertFalse(SessionRunStopper.stopIfRunning(agent, tracker, USER, SESSION));
    }

    @Test
    void stopIfRunning_blankSession_isNoop() {
        SessionActivityTracker tracker = new SessionActivityTracker();
        HarnessAgent agent = mock(HarnessAgent.class);
        assertFalse(SessionRunStopper.stopIfRunning(agent, tracker, USER, "  "));
        verify(agent, never()).interrupt(anyString(), anyString());
    }
}
