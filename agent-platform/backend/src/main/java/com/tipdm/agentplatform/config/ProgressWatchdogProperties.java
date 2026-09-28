package com.tipdm.agentplatform.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * L3 停滞看护配置：阈值从配置文件读取，便于按部署环境调整。
 */
@Component
@ConfigurationProperties(prefix = "agent-platform.progress-watchdog")
public class ProgressWatchdogProperties {

    /** 停滞判定阈值（分钟）：超过该分钟无活动且该继续推进 → 疑似停滞。 */
    private long stallMinMinutes = 15;

    /** 同一会话两次补醒最小间隔（分钟），避免反复唤醒烧 token。 */
    private long wakeCooldownMinutes = 30;

    /** 扫描只看最近活跃过的会话（小时）。 */
    private long activeWindowHours = 24;

    /**
     * 停滞告知阈值（分钟）：会话空闲超过该值且未被判定为「已完成」，即向用户推一条
     * 告警。与 {@code stallMinMinutes} 分离——后者只决定要不要自动补醒，
     * 前者决定要不要告诉人；无法判定补醒的会话（UNKNOWN）也必须能被看见。
     */
    private long stallAlertMinMinutes = 30;

    /**
     * HITL 等待告知阈值（分钟）：会话存在挂起的表单/确认（ASKING 或活闸门登记）
     * 且空闲超过该值，即推送一条独立的「等待你输入」通知。与停滞告知分离——
     * 等人工不是「停摆」，用户打开会话处理即可，因此用独立去重键且阈值显著更低。
     */
    private long hitlAlertMinMinutes = 3;

    public long getStallMinMinutes() {
        return stallMinMinutes;
    }

    public void setStallMinMinutes(long stallMinMinutes) {
        this.stallMinMinutes = stallMinMinutes;
    }

    public long getWakeCooldownMinutes() {
        return wakeCooldownMinutes;
    }

    public void setWakeCooldownMinutes(long wakeCooldownMinutes) {
        this.wakeCooldownMinutes = wakeCooldownMinutes;
    }

    public long getActiveWindowHours() {
        return activeWindowHours;
    }

    public void setActiveWindowHours(long activeWindowHours) {
        this.activeWindowHours = activeWindowHours;
    }

    public long getStallAlertMinMinutes() {
        return stallAlertMinMinutes;
    }

    public void setStallAlertMinMinutes(long stallAlertMinMinutes) {
        this.stallAlertMinMinutes = stallAlertMinMinutes;
    }

    public long getHitlAlertMinMinutes() {
        return hitlAlertMinMinutes;
    }

    public void setHitlAlertMinMinutes(long hitlAlertMinMinutes) {
        this.hitlAlertMinMinutes = hitlAlertMinMinutes;
    }

    /**
     * 同一轮停滞最多补醒几次（V40）。
     *
     * <p>判据改为平台事实后，UNKNOWN/IDLE 也会补醒——没有封顶，一个卡死的会话会
     * 每 {@code wakeCooldownMinutes} 分钟补醒一次，无限烧 token 且永不收敛。
     * 达上限即停止自愈、置 needs_human 并升级为 error 级告警转人工。</p>
     */
    private int maxWakeAttempts = 3;

    public int getMaxWakeAttempts() {
        return maxWakeAttempts;
    }

    public void setMaxWakeAttempts(int maxWakeAttempts) {
        this.maxWakeAttempts = maxWakeAttempts;
    }
}
