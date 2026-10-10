package com.tipdm.agentplatform.service;

import com.tipdm.agentplatform.config.AutoResumeProperties;
import com.tipdm.agentplatform.config.ProgressWatchdogProperties;
import com.tipdm.agentplatform.service.notify.AlertNotifier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

/**
 * HITL 等待作为独立通知类型的告警路由（maybeAlertStall 拆分）。
 *
 * <p>锁三条规则：① 会话在等人工输入时走 hitl-wait 独立去重键（与 stall 键互不
 * 抑制，否则「未读抑制」会让两条通知互相吞掉）；② 阈值是 hitlAlertMinMinutes
 * （分钟级可见），不是停滞告警的 30 分钟；③ 不等人工的会话仍走原 stall 键、
 * error 级，行为不变。</p>
 */
class SessionProgressHitlAlertTest {

    private AlertNotifier alertNotifier;
    private SessionProgressService service;

    @BeforeEach
    void setUp() {
        alertNotifier = mock(AlertNotifier.class);
        // maybeAlertStall 只消费 watchdogProps 与 alertNotifier，其余依赖可空
        service = new SessionProgressService(
                null, null, null, null, null,
                new ProgressWatchdogProperties(), null, alertNotifier, null, null, null,
                new AutoResumeProperties());
    }

    private void alert(int idleMinutes, boolean waitingHuman) {
        service.maybeAlertStall("agent-1", "session-1", "user-1",
                new SessionProgressService.NextActionDecision("初稿", SessionProgressService.NEXT_WAIT_HITL),
                Instant.now().minusSeconds(idleMinutes * 60L),
                0, false, waitingHuman);
    }

    @Test
    void hitlWaitGoesToDedicatedKeyAtLowThreshold() {
        alert(5, true);
        ArgumentCaptor<AlertNotifier.AlertRequest> captor =
                ArgumentCaptor.forClass(AlertNotifier.AlertRequest.class);
        verify(alertNotifier).publish(captor.capture());
        AlertNotifier.AlertRequest req = captor.getValue();
        assertEquals("hitl-wait:session-1", req.alertKey());
        assertEquals(AlertNotifier.LEVEL_WARN, req.level());
        assertEquals("session-1", req.sessionId());
    }

    @Test
    void hitlWaitBelowThresholdIsSilent() {
        alert(2, true); // 低于默认 3 分钟阈值
        verify(alertNotifier, never()).publish(org.mockito.ArgumentMatchers.any());
    }

    @Test
    void hitlWaitNeverFallsThroughToStallKey() {
        // 即使空闲 60 分钟，等人工的会话也只发 hitl-wait，不再叠加 stall 告警
        alert(60, true);
        ArgumentCaptor<AlertNotifier.AlertRequest> captor =
                ArgumentCaptor.forClass(AlertNotifier.AlertRequest.class);
        verify(alertNotifier).publish(captor.capture());
        assertEquals("hitl-wait:session-1", captor.getValue().alertKey());
    }

    @Test
    void stallWithoutHumanUsesGenericKeyAndErrorLevel() {
        alert(35, false);
        ArgumentCaptor<AlertNotifier.AlertRequest> captor =
                ArgumentCaptor.forClass(AlertNotifier.AlertRequest.class);
        verify(alertNotifier).publish(captor.capture());
        AlertNotifier.AlertRequest req = captor.getValue();
        assertEquals("stall:session-1", req.alertKey());
        assertEquals(AlertNotifier.LEVEL_ERROR, req.level());
        assertTrue(req.title().contains("可能已停摆"));
    }

    @Test
    void doneNeverAlerts() {
        service.maybeAlertStall("agent-1", "session-1", "user-1",
                new SessionProgressService.NextActionDecision(null, SessionProgressService.NEXT_DONE),
                Instant.now().minusSeconds(3600), 0, false, true);
        verify(alertNotifier, never()).publish(org.mockito.ArgumentMatchers.any());
    }
}
