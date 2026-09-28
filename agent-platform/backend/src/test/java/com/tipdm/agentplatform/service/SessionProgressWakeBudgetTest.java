package com.tipdm.agentplatform.service;

import com.tipdm.agentplatform.domain.AgentSessionProgress;
import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * 补醒预算核算（V40 真修复的封顶部分）。
 *
 * <p>判据从「模型自述」改成「平台事实」后，UNKNOWN/IDLE 的会话也会被补醒——
 * 若计数规则写错（比如把补醒本身算作进展），封顶永远触发不了，故障形态会从
 * 「静默空转」退化成「无限补醒烧 token」。这几条断言锁的就是这个规则。</p>
 */
class SessionProgressWakeBudgetTest {

    private static AgentSessionProgress row(int wakeCount) {
        AgentSessionProgress p = new AgentSessionProgress();
        p.setWakeCount(wakeCount);
        p.setLastActiveAt(Instant.now().minusSeconds(3600));
        p.setLastText("上一条尾文本");
        return p;
    }

    @Test
    void firstSightStartsAtZero() {
        assertEquals(1, SessionProgressService.computeWakeCount(null, false, false, true));
        assertEquals(0, SessionProgressService.computeWakeCount(null, false, false, false));
    }

    @Test
    void accumulatesWhenNoProgress() {
        AgentSessionProgress existing = row(1);
        assertEquals(2, SessionProgressService.computeWakeCount(existing, false, false, true));
        // 未补醒时计数保持不变（不是归零）
        assertEquals(1, SessionProgressService.computeWakeCount(existing, false, false, false));
    }

    @Test
    void progressResetsCounter() {
        AgentSessionProgress existing = row(3);
        assertEquals(1, SessionProgressService.computeWakeCount(existing, true, false, true));
    }

    @Test
    void legitWaitDoesNotConsumeBudget() {
        // 等人类应答 / 等 inbox 通知 / 别处有 run：重置为 0，不应把等待算进补醒次数
        AgentSessionProgress existing = row(2);
        assertEquals(0, SessionProgressService.computeWakeCount(existing, false, true, false));
    }

    @Test
    void capIsReachableExactly() {
        // 三次补醒后计数为 3 = 默认上限 → 下一轮 wakeCapped 成立，停止自愈
        AgentSessionProgress existing = row(1);
        int after = SessionProgressService.computeWakeCount(existing, false, false, true);
        assertEquals(2, after);
        existing.setWakeCount(after);
        after = SessionProgressService.computeWakeCount(existing, false, false, true);
        assertEquals(3, after);
    }
}
