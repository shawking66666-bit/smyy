package com.tipdm.agentplatform.harness;

import com.tipdm.agentplatform.config.AutoResumeProperties;
import com.tipdm.agentplatform.repository.AgentSessionOwnerRepository;
import com.tipdm.agentplatform.service.notify.AlertNotifier;
import io.agentscope.harness.agent.bus.MessageBus;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * run 静默探测器（可靠性收口专项·批次2，2026-09-15 升级为「报警 + 自动恢复」）。
 *
 * <p><b>问题</b>：LLM 流式响应中途停滞时，run 在框架侧依然「活跃」
 * （{@link SessionActivityTracker} 计数 &gt; 0、run-timeout 不触发（超时取消链
 * 在框架 BufferedReader 锁上死锁，见 JdkHttpTransport 修复）、Progress watchdog
 * 只覆盖空闲会话）——2026-09-14 当日 4 次停滞每次都靠人工 jstack + netstack
 * 才确认性质。</p>
 *
 * <p><b>两级机制</b>：</p>
 * <ol>
 *   <li><b>报警级</b>（{@code agent-platform.silence-detect-minutes}，默认 20 分钟，
 *       覆盖 8~20 分钟的典型停滞 episode、不误报 30 分钟上限的合法异步工具执行）：
 *       打 WARN 日志（同一 episode 冷却内只报一次），可接入外部告警。</li>
 *   <li><b>恢复级</b>（{@code agent-platform.silence-recover-minutes}，默认 60 分钟，
 *       为历史最长自愈时间的 3 倍以上）：判定 run 已死，自动恢复——向会话 inbox
 *       push 恢复提示（由 {@code InboxWatchdogWakeupService} 复用 wakeup 全链路
 *       补醒，从最后一个成功工具边界后续推，天然幂等），随后
 *       {@link SessionActivityTracker#forceEnd} 释放活跃计数 + 删 run 租约。
 *       恢复失败（inboxPush 异常）时 5 分钟后重试，会话保持原状。</li>
 * </ol>
 *
 * <p><b>边界</b>：僵尸 run 的线程与 SSE 订阅在框架侧依然泄漏（取消链死锁的残余，
 * 每次停滞约 2 个线程，重启回收）；恢复是「逻辑终止 + checkpoint 重放」而非
 * 真正 dispose——框架侧 JdkHttpTransport 死锁修复落地后，流停滞会以
 * TimeoutException 正常收尾，本探测器退化为纯观测兜底。恢复后若僵尸 run 极端
 * 情况下自愈，其事件被静默丢弃（订阅已撕），由 409 互斥守卫防止新 run 与其互踩。</p>
 */
@Component
public class RunSilenceDetector {

    private static final Logger log = LoggerFactory.getLogger(RunSilenceDetector.class);

    /** 同一会话两次静默告警的最小间隔（覆盖一个典型停滞 episode）。 */
    private static final long ALERT_COOLDOWN_MILLIS = 15 * 60_000L;

    /** 恢复尝试失败后的重试间隔。 */
    private static final long RECOVER_RETRY_MILLIS = 5 * 60_000L;

    private final SessionEventClock eventClock;
    private final SessionActivityTracker activityTracker;
    private final RunLeaseStore leaseStore;
    private final MessageBus messageBus;
    private final AgentSessionOwnerRepository ownerRepository;
    private final AlertNotifier alertNotifier;
    private final AutoResumeProperties autoResumeProperties;
    private final long thresholdMillis;
    private final long recoverThresholdMillis;

    /** sessionId → 上次告警时刻。 */
    private final ConcurrentHashMap<String, Long> lastAlertAt = new ConcurrentHashMap<>();

    /** sessionId → 上次恢复尝试时刻（失败重试节流）。 */
    private final ConcurrentHashMap<String, Long> lastRecoverAttemptAt = new ConcurrentHashMap<>();

    public RunSilenceDetector(
            SessionEventClock eventClock,
            SessionActivityTracker activityTracker,
            RunLeaseStore leaseStore,
            MessageBus messageBus,
            AgentSessionOwnerRepository ownerRepository,
            AlertNotifier alertNotifier,
            AutoResumeProperties autoResumeProperties,
            @Value("${agent-platform.silence-detect-minutes:20}") long silenceDetectMinutes,
            @Value("${agent-platform.silence-recover-minutes:60}") long silenceRecoverMinutes) {
        this.eventClock = eventClock;
        this.activityTracker = activityTracker;
        this.leaseStore = leaseStore;
        this.messageBus = messageBus;
        this.ownerRepository = ownerRepository;
        this.alertNotifier = alertNotifier;
        this.autoResumeProperties = autoResumeProperties;
        this.thresholdMillis = silenceDetectMinutes * 60_000L;
        this.recoverThresholdMillis = silenceRecoverMinutes * 60_000L;
    }

    @Scheduled(fixedDelay = 60_000, initialDelay = 90_000)
    public void sweep() {
        long now = System.currentTimeMillis();
        for (Map.Entry<String, Long> entry : eventClock.snapshot().entrySet()) {
            String sessionId = entry.getKey();
            if (!activityTracker.isRunning(sessionId)) {
                continue;
            }
            long silence = now - entry.getValue();
            if (silence < thresholdMillis) {
                continue;
            }
            if (silence >= recoverThresholdMillis) {
                attemptRecovery(sessionId, silence, now);
            } else {
                alert(sessionId, silence, now);
            }
        }
    }

    /** 报警级：同一 episode 冷却内只报一次。 */
    private void alert(String sessionId, long silence, long now) {
        Long last = lastAlertAt.get(sessionId);
        if (last != null && now - last < ALERT_COOLDOWN_MILLIS) {
            return;
        }
        lastAlertAt.put(sessionId, now);
        log.warn(
                "Run silence detected: session {} has an active run but no agent event "
                        + "for {} min — likely upstream LLM stream stall (episodes typically "
                        + "self-heal in 8-20 min; auto-recovery triggers at {} min). "
                        + "Confirm via jstack: blocked on HttpResponseInputStream.read",
                sessionId, silence / 60_000, recoverThresholdMillis / 60_000);
        alertNotifier.publish(new AlertNotifier.AlertRequest(
                AlertNotifier.LEVEL_WARN,
                String.format("会话有 run 在跑但已 %d 分钟无事件，疑似上游流停滞", silence / 60_000),
                "典型停滞 episode 会在 8~20 分钟内自愈；平台将在 "
                        + (recoverThresholdMillis / 60_000) + " 分钟时判定 run 已死并自动恢复。"
                        + "若长时间未恢复，可打开会话确认进度。",
                resolveUserId(sessionId), sessionId, null, "silence:" + sessionId));
    }

    /** 会话归属用户（告警按用户投递；查不到时 AlertNotifier 自行忽略）。 */
    private String resolveUserId(String sessionId) {
        try {
            return ownerRepository.findBySessionId(sessionId).stream()
                    .findFirst()
                    .map(owner -> owner.getUserId())
                    .orElse(null);
        } catch (RuntimeException e) {
            log.debug("Run silence: owner lookup failed for {}: {}", sessionId, e.getMessage());
            return null;
        }
    }

    /**
     * 恢复级：inbox push 恢复提示 → 成功后 forceEnd 释放计数 + 删租约。
     * push 失败保留现场，节流后重试。
     */
    private void attemptRecovery(String sessionId, long silence, long now) {
        Long last = lastRecoverAttemptAt.get(sessionId);
        if (last != null && now - last < RECOVER_RETRY_MILLIS) {
            return;
        }
        lastRecoverAttemptAt.put(sessionId, now);
        boolean autoResume = autoResumeProperties.isEnabled();
        log.error(
                "Run silence recovery: session {} has an active run but no agent event for "
                        + "{} min — declaring the run dead (auto-resume={})",
                sessionId, silence / 60_000, autoResume);
        alertNotifier.publish(new AlertNotifier.AlertRequest(
                AlertNotifier.LEVEL_ERROR,
                String.format("会话 run 静默 %d 分钟，平台已判定其死亡", silence / 60_000),
                autoResume
                        ? "平台已向会话 inbox 投递恢复提示，会话将从最后一个成功工具边界续跑。"
                        + "若恢复后仍无进展，需要人工接手。"
                        : "平台已终止该 run 并释放会话占用，但自动续跑已关闭，不会自动恢复——"
                        + "请在会话中手动发一条消息继续。",
                resolveUserId(sessionId), sessionId, null, "silence-recover:" + sessionId));
        // 总开关关闭：不推恢复提示（不续跑），但释放僵尸 run 占用（纯清理）——
        // 否则会话被已死的 run 占着，用户手动续跑会撞 409 互斥。
        if (!autoResume) {
            releaseDeadRun(sessionId);
            log.error("Run silence recovery: session {} run declared dead; activity released, "
                    + "lease deleted, no recovery hint pushed (auto-resume disabled)", sessionId);
            return;
        }
        String hint = String.format(
                "<system-notification>Platform watchdog: the previous run in this session was "
                        + "silent for %d minutes (likely an upstream LLM stream stall) and has "
                        + "been declared dead by the platform. Before doing anything else, "
                        + "self-check current progress (task list and workspace files) to "
                        + "determine which deliverables are already written and which are "
                        + "missing, then decide whether to resume or redispatch the unfinished "
                        + "part.</system-notification>",
                silence / 60_000);
        Map<String, Object> payload = Map.of(
                "type", "hint",
                "id", UUID.randomUUID().toString().replace("-", ""),
                "hint", hint,
                "source", "run_silence_recovery");
        messageBus.inboxPush(sessionId, payload)
                .doOnSuccess(v -> {
                    // 逻辑终止僵尸 run：释放活跃计数（新 run 得以进入，AG-UI 入口
                    // 的 409 互斥守卫据此放行）并清租约（RunLeaseReconciler 不再心跳）。
                    releaseDeadRun(sessionId);
                    log.error(
                            "Run silence recovery: recovery hint pushed for session {} — "
                                    + "activity released, lease deleted; inbox watchdog will "
                                    + "wake the session for checkpoint replay",
                            sessionId);
                })
                .doOnError(e -> log.warn(
                        "Run silence recovery: inboxPush failed for session {}: {} "
                                + "(will retry in {} min)",
                        sessionId, e.getMessage(), RECOVER_RETRY_MILLIS / 60_000))
                .subscribe();
    }

    /** 逻辑终止僵尸 run：释放活跃计数（新 run 得以进入）并清租约与告警/重试记账。 */
    private void releaseDeadRun(String sessionId) {
        activityTracker.forceEnd(sessionId);
        eventClock.clear(sessionId);
        leaseStore.delete(sessionId);
        lastAlertAt.remove(sessionId);
        lastRecoverAttemptAt.remove(sessionId);
    }

    /** 供测试/运维观察的恢复阈值。 */
    Duration recoverThreshold() {
        return Duration.ofMillis(recoverThresholdMillis);
    }
}
