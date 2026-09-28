package com.tipdm.agentplatform.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

import java.time.Instant;

/**
 * 会话进度台账（L3 停滞看护的单一事实源）。
 *
 * <p>字段与意义：</p>
 * <ul>
 *   <li>{@code nextAction}：父智能体下一步语义分类——CONTINUE（应继续推进，停滞看护关注对象）、
 *       WAIT_HITL（等主编闸门/表单，看护必须跳过）、DONE（已完成）、IDLE / UNKNOWN。</li>
 *   <li>{@code progressLine}：父自报的 `[进度]` 原文行（AGENTS 约定），未自报时为空。</li>
 *   <li>{@code lastStallWakeAt}：最近一次「疑似停滞补醒」时间，用于看护防抖（如 30 分钟限一次）。</li>
 * </ul>
 */
@Entity
@Table(name = "agent_session_progress")
public class AgentSessionProgress extends BaseEntity {

    /** 智能体 id（父智能体；file-agent 为确定性 UUID，配置 agent 为库表 UUID）。 */
    @Column(name = "agent_id", nullable = false, length = 64)
    private String agentId;

    /** 会话 id（前端生成的 {@code main-{uuid}}，AG-UI threadId）。 */
    @Column(name = "session_id", nullable = false, length = 255)
    private String sessionId;

    /** 归属用户（冗余自 owners 表，便于按用户查询）。 */
    @Column(name = "user_id", nullable = false, length = 64)
    private String userId;

    /** 阶段/里程碑标签（从 [进度] 行解析，如「二」或自由文本）。 */
    @Column(name = "phase", length = 64)
    private String phase;

    /** 下一步语义分类，见类注释。 */
    @Column(name = "next_action", nullable = false, length = 32)
    private String nextAction;

    /** 父自报 [进度] 行原文（可空）。 */
    @Column(name = "progress_line", columnDefinition = "TEXT")
    private String progressLine;

    /** 转录尾文本摘要（最近一条助手/系统文本），供人工排查。 */
    @Column(name = "last_text", length = 2000)
    private String lastText;

    /** 会话最近一次活跃（取自转录尾消息时间戳；无则落库时间）。 */
    @Column(name = "last_active_at")
    private Instant lastActiveAt;

    /** 最近一次疑似停滞补醒时间（看护防抖用）。 */
    @Column(name = "last_stall_wake_at")
    private Instant lastStallWakeAt;

    /**
     * 本轮停滞已补醒次数（V40）。
     *
     * <p>产生实质进展时归零。达 {@code progress-watchdog.max-wake-attempts} 后看护
     * 停止补醒并置 {@link #needsHuman} —— 判据改成平台事实后 UNKNOWN 也会补醒，
     * 没有封顶就会从「静默空转」退化成「无限补醒烧 token」。</p>
     */
    @Column(name = "wake_count", nullable = false)
    private int wakeCount;

    /**
     * 最近一次实质进展时间（V40）：新消息或尾文本变化即刷新。
     * 补醒本身不算进展，否则计数永远归零、封顶形同虚设。
     */
    @Column(name = "last_progress_at")
    private Instant lastProgressAt;

    /** 补醒达上限仍无进展 → 转人工介入，看护不再自愈（V40）。 */
    @Column(name = "needs_human", nullable = false)
    private boolean needsHuman;

    public String getAgentId() {
        return agentId;
    }

    public void setAgentId(String agentId) {
        this.agentId = agentId;
    }

    public String getSessionId() {
        return sessionId;
    }

    public void setSessionId(String sessionId) {
        this.sessionId = sessionId;
    }

    public String getUserId() {
        return userId;
    }

    public void setUserId(String userId) {
        this.userId = userId;
    }

    public String getPhase() {
        return phase;
    }

    public void setPhase(String phase) {
        this.phase = phase;
    }

    public String getNextAction() {
        return nextAction;
    }

    public void setNextAction(String nextAction) {
        this.nextAction = nextAction;
    }

    public String getProgressLine() {
        return progressLine;
    }

    public void setProgressLine(String progressLine) {
        this.progressLine = progressLine;
    }

    public String getLastText() {
        return lastText;
    }

    public void setLastText(String lastText) {
        this.lastText = lastText;
    }

    public Instant getLastActiveAt() {
        return lastActiveAt;
    }

    public void setLastActiveAt(Instant lastActiveAt) {
        this.lastActiveAt = lastActiveAt;
    }

    public Instant getLastStallWakeAt() {
        return lastStallWakeAt;
    }

    public void setLastStallWakeAt(Instant lastStallWakeAt) {
        this.lastStallWakeAt = lastStallWakeAt;
    }

    public int getWakeCount() {
        return wakeCount;
    }

    public void setWakeCount(int wakeCount) {
        this.wakeCount = wakeCount;
    }

    public Instant getLastProgressAt() {
        return lastProgressAt;
    }

    public void setLastProgressAt(Instant lastProgressAt) {
        this.lastProgressAt = lastProgressAt;
    }

    public boolean isNeedsHuman() {
        return needsHuman;
    }

    public void setNeedsHuman(boolean needsHuman) {
        this.needsHuman = needsHuman;
    }
}
