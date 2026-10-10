package com.tipdm.agentplatform.service;

import com.tipdm.agentplatform.config.AutoResumeProperties;
import com.tipdm.agentplatform.config.ProgressWatchdogProperties;
import com.tipdm.agentplatform.domain.AgentSessionOwner;
import com.tipdm.agentplatform.domain.AgentSessionProgress;
import com.tipdm.agentplatform.harness.RunLeaseStore;
import com.tipdm.agentplatform.harness.ServerSideRunLauncher;
import com.tipdm.agentplatform.harness.SessionActivityTracker;
import com.tipdm.agentplatform.harness.WakeupInterruptRegistrar;
import com.tipdm.agentplatform.service.notify.AlertNotifier;
import com.tipdm.agentplatform.repository.AgentSessionProgressRepository;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolCallState;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.message.UserMessage;
import io.agentscope.core.state.AgentState;
import io.agentscope.harness.agent.HarnessAgent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import reactor.core.scheduler.Schedulers;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * L3 会话进度台账 + 停滞看护（平台级，适用所有智能体）。
 *
 * <p>动机（2026-09-05/06 教材长流程实测）：父智能体可能把「子任务分批返回」误判为
 * 「仍在后台运行」→ 结束回合空等一个不会再来的通知，会话停摆（曾达 10 小时）。
 * 平台无法通用判定「父该不该自己继续」，但能基于两点做保守兜底：</p>
 * <ol>
 *   <li><b>台账</b>：周期扫描活跃会话转录尾文本，解析父自报 `[进度]` 行（AGENTS 约定）
 *       或按尾语关键词分类 next_action（CONTINUE/WAIT_HITL/DONE/IDLE/UNKNOWN）；</li>
 *   <li><b>停滞补醒</b>：next_action=CONTINUE、idle 超过阈值、inbox 无待消费完成条目、
 *       且父回合当前不在运行时 → 补发一次 wakeup 让父自检推进（防抖 30 分钟一次），
 *       WAIT_HITL（等主编闸门）/ DONE 永不补醒。</li>
 * </ol>
 *
 * <p>分类与唤醒判据都是「保守优先」：宁可漏醒等人工，也不误唤醒打扰合法等待/主编流程。</p>
 */
@Service
public class SessionProgressService {

    private static final Logger log = LoggerFactory.getLogger(SessionProgressService.class);

    public static final String NEXT_CONTINUE = "CONTINUE";
    public static final String NEXT_WAIT_HITL = "WAIT_HITL";
    public static final String NEXT_DONE = "DONE";
    public static final String NEXT_IDLE = "IDLE";
    public static final String NEXT_UNKNOWN = "UNKNOWN";

    private static final String KEEP_FILE = ".keep";
    private static final String INBOX_PREFIX = "agentscope_inbox_";

    // 2026-09-15 修正：原 `[^\n]*` 贪婪吞行导致三个可选捕获组永远空匹配——
    // 「固定状态字段优先」分支实际从未生效（被下方关键词启发式掩盖）。改懒惰
    // `[^\n]*?` 并给每组加 `.*?` 扫描前缀，阶段/下步/状态 三组均可稳定捕获。
    private static final Pattern PROGRESS_PATTERN = Pattern.compile(
            "\\[进度\\][^\\n]*?(?:.*?阶段=([^，,\\s]+))?(?:.*?下步=([^，,。\\s]+))?(?:.*?状态=([^，,。\\s]+))?");

    private static final String[] STALL_WORDS = {
            "请稍候", "仍在后台", "仍在运行", "后台运行中", "自动通知", "进行中", "等待自动唤醒"};

    /**
     * 停滞自检提示（注入为 user 消息驱动父自查）。
     * 前缀「[停滞自检]」与前端 transcriptSync.isAsyncNotifyMessage 的隐藏集合对齐，
     * 不会被渲染成主编发言。
     */
    private static final String SELF_CHECK_TEXT = "[停滞自检] 平台检测到本会话长时间无新消息与产物更新，"
            + "且后台无待消费的完成通知。请立即自查并继续：\n"
            + "1) 用 task_list / task_output 核查是否仍有后台子任务及其终态；\n"
            + "2) 若后台任务已终态或不存在，检查当前阶段目标产物是否齐备：齐备则按状态机推进下一步"
            + "（调用对应子智能体或进入 👤闸门表单）；不齐则立即继续调度补齐；\n"
            + "3) 若实际正等待主编输入或闸门表单已挂起，忽略本提示并结束回合。";

    private final SessionOwnerService sessionOwnerService;
    private final SessionProgressRepositoryFacade progressRepository;
    private final AgentAssemblyService assemblyService;
    private final SessionWorkspaceManager sessionWorkspaceManager;
    private final SessionActivityTracker activityTracker;
    private final ProgressWatchdogProperties watchdogProps;
    private final RunLeaseStore runLeaseStore;
    private final AlertNotifier alertNotifier;
    private final PendingFormInterruptStore pendingFormInterruptStore;
    private final WakeupInterruptRegistrar interruptRegistrar;
    private final ServerSideRunLauncher runLauncher;
    private final AutoResumeProperties autoResumeProperties;

    public SessionProgressService(
            SessionOwnerService sessionOwnerService,
            AgentSessionProgressRepository progressRepository,
            AgentAssemblyService assemblyService,
            SessionWorkspaceManager sessionWorkspaceManager,
            SessionActivityTracker activityTracker,
            ProgressWatchdogProperties watchdogProps,
            RunLeaseStore runLeaseStore,
            AlertNotifier alertNotifier,
            PendingFormInterruptStore pendingFormInterruptStore,
            WakeupInterruptRegistrar interruptRegistrar,
            ServerSideRunLauncher runLauncher,
            AutoResumeProperties autoResumeProperties) {
        this.sessionOwnerService = sessionOwnerService;
        this.progressRepository = new SessionProgressRepositoryFacade(progressRepository);
        this.assemblyService = assemblyService;
        this.sessionWorkspaceManager = sessionWorkspaceManager;
        this.activityTracker = activityTracker;
        this.watchdogProps = watchdogProps;
        this.runLeaseStore = runLeaseStore;
        this.alertNotifier = alertNotifier;
        this.pendingFormInterruptStore = pendingFormInterruptStore;
        this.interruptRegistrar = interruptRegistrar;
        this.runLauncher = runLauncher;
        this.autoResumeProperties = autoResumeProperties;
    }

    /** 供单测/工具复用：对一段尾部文本做语义分类。 */
    public static NextActionDecision analyzeText(String tail) {
        if (tail == null || tail.isBlank()) {
            return new NextActionDecision(null, NEXT_UNKNOWN);
        }
        Matcher m = PROGRESS_PATTERN.matcher(tail);
        String phase = null;
        String step = null;
        String status = null;
        if (m.find()) {
            phase = m.group(1);
            step = m.group(2);
            status = m.group(3);
        }
        // 固定状态字段优先于自然语言启发式，避免“已完成但下步=继续...”造成误唤醒。
        if ("已完成".equals(status)) {
            return new NextActionDecision(phase, NEXT_DONE);
        }
        if ("等待人工".equals(status)) {
            return new NextActionDecision(phase, NEXT_WAIT_HITL);
        }
        if ("已阻塞".equals(status)) {
            return new NextActionDecision(phase, NEXT_IDLE);
        }
        if ("执行中".equals(status) || "部分完成".equals(status)) {
            return new NextActionDecision(phase, NEXT_CONTINUE);
        }
        if (step != null) {
            if (step.contains("闸门") || step.contains("等待") || step.contains("确认")) {
                return new NextActionDecision(phase, NEXT_WAIT_HITL);
            }
            if (step.startsWith("继续") || step.startsWith("调用") || step.contains("spawn")) {
                return new NextActionDecision(phase, NEXT_CONTINUE);
            }
            if (step.contains("完成") || step.contains("结束")) {
                return new NextActionDecision(phase, NEXT_DONE);
            }
        }
        String t = tail;
        if (t.contains("[完成]") || t.contains("定稿") || t.contains("📕")) {
            return new NextActionDecision(phase, NEXT_DONE);
        }
        // 后台任务等待语义优先于「闸门」字样（2026-09-07 盲区实证：教材会话尾文本
        // 「…仍在运行中…完成后统一推进主编闸门」——"闸门"只是未来计划式提法，实际
        // 在等后台内审任务，却因闸门关键词命中 WAIT_HITL → 永不补醒 → 死等 8h+）。
        // STALL 词（仍在运行/后台运行中/进行中…）表达「当前等系统/后台」→ CONTINUE；
        // 真正等主编的表述（提交闸门等确认、等待主编放行）不含 STALL 词，仍走下方闸门分支。
        for (String w : STALL_WORDS) {
            if (t.contains(w)) {
                return new NextActionDecision(phase, NEXT_CONTINUE);
            }
        }
        // 「无闸门未决」类否定表述（2026-09-15 实证：重启恢复自查尾文本「结论：无闸门
        // 未决、无重复派发…派 17e 前…」因含「闸门」二字且尾段无 ✅，被下方闸门分支
        // 误判 WAIT_HITL → 永不补醒，会话自 20:45 起死等）。智能体明确自述无待决闸门
        // 即无可等对象 → 按可推进处理；若实际仍在等主编，自检提示自带「等待则结束
        // 回合」指示，误醒代价为一次空转（wake-cooldown 兜底防刷）。
        if (t.contains("无闸门未决") || t.contains("无未决闸门") || t.contains("闸门无未决")
                || t.contains("无待决闸门") || t.contains("无挂起闸门")) {
            return new NextActionDecision(phase, NEXT_CONTINUE);
        }
        boolean hasOk = t.contains("✅");
        if (t.contains("GATE_WAIT") || (t.contains("闸门") && !hasOk)
                || (t.contains("主编") && (t.contains("表单") || t.contains("确认")) && !hasOk)) {
            return new NextActionDecision(phase, NEXT_WAIT_HITL);
        }
        return new NextActionDecision(phase, NEXT_UNKNOWN);
    }

    /**
     * 读取某会话进度台账（无记录返回缺省 UNKNOWN 视图）。
     *
     * <p>{@code stallNow}：next_action=CONTINUE 且 idle 超过阈值时为 true，供前端直接打徽标。
     * {@code hitlStuck}：会话状态残留「ASKING 且非表单/闸门类」的工具调用时为 true——此类
     * 权限确认（如后台子任务的 web_search）的应答无法经 resume 送达，用户在前端无任何
     * 入口解卡，只能调 recover 清除残留（2026-09-12 资料准备实测）。</p>
     */
    @Transactional(readOnly = true)
    public com.tipdm.agentplatform.web.dto.RuntimeDtos.SessionProgressResponse sessionProgress(
            String agentId, String sessionId) {
        var p = progressRepository.findByAgentIdAndSessionId(agentId, sessionId);
        if (p == null) {
            return new com.tipdm.agentplatform.web.dto.RuntimeDtos.SessionProgressResponse(
                    sessionId, null, NEXT_UNKNOWN, null, null, null, null, false, false);
        }
        boolean stallNow = NEXT_CONTINUE.equals(p.getNextAction())
                && p.getLastActiveAt() != null
                && Duration.between(p.getLastActiveAt(), Instant.now()).toMinutes()
                        >= watchdogProps.getStallMinMinutes();
        boolean hitlStuck = hasUnanswerableAsk(agentId, sessionId, p.getUserId());
        return new com.tipdm.agentplatform.web.dto.RuntimeDtos.SessionProgressResponse(
                sessionId, p.getPhase(), p.getNextAction(), p.getProgressLine(),
                p.getLastText(), p.getLastActiveAt(), p.getUpdatedAt(), stallNow, hitlStuck);
    }

    /** 表单/闸门类工具：ASKING 时前端有可交互卡片，不算卡死。 */
    private static final List<String> ANSWERABLE_HITL_TOOLS =
            List.of("ui_gate", "ui_form_advanced", "ui_form", "ui_card");

    /**
     * 检测会话状态是否残留「无法应答的权限确认」：最后一条 assistant 消息中存在
     * ASKING 状态且不属于表单/闸门类的 ToolUseBlock（语义与框架
     * {@code ReActAgent.askingToolCalls} 一致，排除可正常应答的 HITL 表单）。
     * 读不到状态一律视为未卡死（宁漏勿误报——误报会让用户 recover 掉正常会话）。
     */
    private boolean hasUnanswerableAsk(String agentId, String sessionId, String userId) {
        HarnessAgent agent;
        try {
            agent = assemblyService.requireAssembledById(agentId);
        } catch (RuntimeException e) {
            return false;
        }
        if (agent == null) {
            return false;
        }
        List<Msg> context;
        try {
            context = agent.getStateStore()
                    .get(userId, sessionId, "agent_state", AgentState.class)
                    .map(AgentState::getContext)
                    .filter(c -> c != null)
                    .orElse(List.of());
        } catch (RuntimeException e) {
            log.debug("Progress: hitlStuck state read failed {}: {}", sessionId, e.getMessage());
            return false;
        }
        for (int i = context.size() - 1; i >= 0; i--) {
            Msg m = context.get(i);
            if (m.getRole() != io.agentscope.core.message.MsgRole.ASSISTANT) {
                continue;
            }
            for (var block : m.getContent()) {
                if (block instanceof io.agentscope.core.message.ToolUseBlock t
                        && t.getState() == io.agentscope.core.message.ToolCallState.ASKING
                        && !ANSWERABLE_HITL_TOOLS.contains(t.getName())) {
                    return true;
                }
            }
            return false; // 只看最后一条 assistant 消息（与框架 askingToolCalls 同口径）
        }
        return false;
    }

    /**
     * 停滞看护主循环：扫描活跃会话 → 更新台账 → 判定是否补醒。
     *
     * <p><b>刻意不加 @Transactional</b>（2026-09-17）：本方法末尾会
     * {@code agent.streamEvents(...).subscribe(...)} 发起补醒 run，而 run 会写自己的
     * stateStore（另一个连接）。若整个方法处在一个事务里，run 与事务生命周期完全脱钩——
     * 它可能读到未提交的台账、也可能在事务回滚后仍在跑，且事务要等 run 的首次 DB 交互
     * 才结束（长事务占连接）。去掉方法级事务后每步落库各自短事务。</p>
     */
    public void scanAndGuard() {
        List<AgentSessionOwner> owners;
        try {
            owners = sessionOwnerService.recentActiveSince(
                    Instant.now().minus(Duration.ofHours(watchdogProps.getActiveWindowHours())));
        } catch (RuntimeException e) {
            log.warn("Progress scan: owners query failed: {}", e.getMessage());
            return;
        }
        for (AgentSessionOwner owner : owners) {
            try {
                scanOne(owner);
            } catch (RuntimeException e) {
                log.warn("Progress scan failed for {}: {}", owner.getSessionId(), e.getMessage());
            }
        }
    }

    private void scanOne(AgentSessionOwner owner) {
        String agentId = owner.getAgentId();
        String sessionId = owner.getSessionId();
        String userId = owner.getUserId();
        if (activityTracker.isRunning(sessionId)) {
            return; // 父回合正在跑，不需要看护
        }
        HarnessAgent agent = assemblyService.requireAssembledById(agentId);
        if (agent == null) {
            return; // 子智能体运行期 id 等不可装配的会话不处理
        }
        List<Msg> context;
        try {
            context = agent.getStateStore()
                    .get(userId, sessionId, "agent_state", AgentState.class)
                    .map(AgentState::getContext)
                    .filter(c -> c != null)
                    .orElse(List.of());
        } catch (RuntimeException e) {
            log.debug("Progress: state read failed {}: {}", sessionId, e.getMessage());
            return;
        }
        // 提取「尾文本」：最后一条含文本块的消息（assistant/user 均可，工具行不算）。
        String tailText = "";
        Instant lastActive = parseTs(lastMessageTimestamp(context));
        for (int i = context.size() - 1; i >= 0 && tailText.isEmpty(); i--) {
            Msg m = context.get(i);
            for (var block : m.getContent()) {
                if (block instanceof TextBlock tb && tb.getText() != null && !tb.getText().isBlank()) {
                    tailText = tb.getText();
                    break;
                }
            }
        }
        if (tailText.isBlank() && context.isEmpty()) {
            return;
        }
        String clipped = tailText.length() > 1900 ? tailText.substring(0, 1900) : tailText;
        NextActionDecision decision = analyzeText(clipped);
        Instant activeAt = lastActive != null ? lastActive : Instant.now();

        // ── 判据：平台自有事实（V40 真修复）──────────────────────────────────
        // 旧判据 `decision.action == CONTINUE` 把「该不该继续」押在模型自述上：
        // 模型不按 AGENTS 约定输出 [进度] 行 → UNKNOWN → 既不补醒也不告警 →
        // 会话静默空转（教材会话 2026-09-16 实证 7 小时）。现在改为四个平台
        // 能自己查到的硬信号，文本分类只用于展示与告警文案，不再参与决策。
        AgentSessionProgress existing = progressRepository.findByAgentIdAndSessionId(agentId, sessionId);
        boolean idleLong = Duration.between(activeAt, Instant.now()).toMinutes()
                >= watchdogProps.getStallMinMinutes();
        boolean pendingInbox = inboxHasPending(sessionId);
        boolean waitingHuman = waitingForHuman(agentId, sessionId, context);
        boolean activeElsewhere = hasActiveLease(sessionId);
        boolean finished = NEXT_DONE.equals(decision.action);

        // 进展核算：只有真变化（新消息/尾文本变化）才算进展，补醒本身不算，
        // 否则计数永远归零、封顶形同虚设。
        boolean progressed = existing == null
                || existing.getLastActiveAt() == null
                || activeAt.isAfter(existing.getLastActiveAt())
                || !Objects.equals(existing.getLastText(), clipped);
        // 「正在等人类/等通知/别处有 run」属合法等待，不消耗补醒预算。
        boolean legitWait = waitingHuman || pendingInbox || activeElsewhere;
        int baseWakeCount = computeWakeCount(existing, progressed, legitWait, false);
        boolean wakeCapped = baseWakeCount >= Math.max(watchdogProps.getMaxWakeAttempts(), 1);

        boolean shouldWake = autoResumeProperties.isEnabled()
                && idleLong && !finished && !waitingHuman && !pendingInbox
                && !activeElsewhere && !wakeCapped && canWakeAgain(existing);

        boolean needsHuman = existing != null && existing.isNeedsHuman();
        if (wakeCapped && idleLong && !finished && !legitWait) {
            needsHuman = true; // 停止自愈，转人工
        }
        int wakeCount = computeWakeCount(existing, progressed, legitWait, shouldWake);
        Instant lastProgressAt = (progressed || existing == null)
                ? Instant.now()
                : (existing.getLastProgressAt() == null ? activeAt : existing.getLastProgressAt());

        progressRepository.upsert(
                UUID.randomUUID(), agentId, sessionId, userId,
                decision.phase, decision.action, extractProgressLine(clipped), clipped,
                activeAt, shouldWake ? Instant.now() : (existing != null ? existing.getLastStallWakeAt() : null),
                wakeCount, lastProgressAt, needsHuman);

        if (shouldWake) {
            log.warn("Progress watchdog: session {} idle >{}min with no active run, empty inbox and "
                            + "no pending HITL (next={}), injecting self-check message (agent={}, user={}, wake {}/{})",
                    sessionId, watchdogProps.getStallMinMinutes(), decision.action, agentId, userId,
                    wakeCount, watchdogProps.getMaxWakeAttempts());
            // 实测：空 inbox 时 enqueueWakeup 只会让 runWakeup drain 到空 → 直接 skip，
            // 父根本不被驱动（2026-09-06 14:58 补醒无效复现）。因此改为直接注入一条
            // 「停滞自检」user 消息（前缀与前端隐藏规则对齐，不冒充主编），让父真正跑
            // 一轮 task_list/task_output 自查并推进。
            Msg selfCheck = new UserMessage(SELF_CHECK_TEXT);
            RuntimeContext rtc = RuntimeContext.builder()
                    .sessionId(sessionId)
                    .userId(userId)
                    .build();
            // 服务端自发 run 统一经 {@link ServerSideRunLauncher} 发起（2026-09-20 收口）。
            // 自检注入 run 是服务端自发 run 的第三个入口（SSE=resolver、wakeup=
            // AguiWakeupTarget 之外），此前直接 streamEvents().subscribe()：run 若以
            // ui_gate 挂起收尾，框架与平台登记表均无该中断——reaper 扫不到（30 分钟
            // 超时取消失效）、本服务下轮也判"无 pending HITL"继续注入自检，会话陷入
            // 重渲染死循环（main-78d39f79 实证 16:16–17:47 四轮）。launcher 统一完成
            // 租约登记 + 收尾闸门双登记，本入口不再各自为政。
            runLauncher.launch(agent, List.of(selfCheck), rtc, agentId, userId, sessionId)
                    .subscribeOn(Schedulers.boundedElastic())
                    .subscribe(
                            ev -> { /* run 产出的消息由 state store 自行持久化 */ },
                            err -> log.warn("Progress self-check run failed for session {}: {}",
                                    sessionId, err.getMessage()));
        }
        // 无论是否补醒，都要把「会话停住了」这件事告诉人：补醒只覆盖 CONTINUE，
        // UNKNOWN/IDLE/WAIT_HITL 的会话一旦停住，平台此前没有任何机制让人知道。
        maybeAlertStall(agentId, sessionId, userId, decision, activeAt, wakeCount, needsHuman, waitingHuman);
    }

    /**
     * 停滞告知（只报不治）：会话空闲超阈值且未被判定为已完成 → 推一条告警给用户。
     *
     * <p><b>为什么单独做</b>：自动补醒的条件是 {@code next_action=CONTINUE}，
     * 而 CONTINUE 又依赖模型自报的 {@code [进度]} 行或尾语关键词。模型不守约时
     * 判为 UNKNOWN → 不补醒 → 会话静默空转，用户完全无从知晓（教材会话
     * 2026-09-16 实证：连续空转 3.5 小时才被人工发现）。告警把「平台的无能为力」
     * 转成「人的可操作信息」，不做任何自愈动作，也就不会误伤合法等待。</p>
     *
     * <p><b>HITL 等待是独立类型</b>：会话有挂起表单/确认（ASKING 或活闸门登记）
     * 时，智能体不是「停摆」而是在等人工输入——动作项明确（去把表单填了），
     * 因此拆成独立去重键 {@code hitl-wait:{sessionId}}、level=warn、阈值更低
     * （默认 3 分钟），与停滞告警（{@code stall:{sessionId}}，error 级，30 分钟）
     * 互不抑制。复用 {@link AlertNotifier} 的未读抑制去重，可每轮无条件调用。</p>
     */
    void maybeAlertStall(String agentId, String sessionId, String userId,
                         NextActionDecision decision, Instant activeAt,
                         int wakeCount, boolean needsHuman, boolean waitingHuman) {
        if (NEXT_DONE.equals(decision.action)) {
            return; // 正常收尾，不打扰
        }
        long idleMinutes = Duration.between(activeAt, Instant.now()).toMinutes();
        // 独立 HITL 等待告知：优先于一切停滞判定——会话在等输入时用户需要的
        // 是「去处理表单」这个动作项，而不是「会话可能停摆」的模糊告警。
        if (waitingHuman) {
            if (idleMinutes < watchdogProps.getHitlAlertMinMinutes()) {
                return;
            }
            alertNotifier.publish(new AlertNotifier.AlertRequest(
                    AlertNotifier.LEVEL_WARN,
                    String.format("智能体在等你输入（已等待 %d 分钟）", idleMinutes),
                    "会话存在挂起的交互（表单/确认待处理），智能体暂停等待人工输入。\n"
                            + "请打开会话处理挂起的表单或确认，处理后智能体会自动继续运行。",
                    userId, sessionId, agentId, "hitl-wait:" + sessionId));
            return;
        }
        if (idleMinutes < watchdogProps.getStallAlertMinMinutes()) {
            return;
        }
        // 达补醒上限后停止自愈，必须明确告诉人「平台做不了了」（去重键与停滞告警
        // 不同，避免两条通知互相抑制：未读抑制是同 key 才生效）。
        if (needsHuman) {
            alertNotifier.publish(new AlertNotifier.AlertRequest(
                    AlertNotifier.LEVEL_ERROR,
                    String.format("会话需要人工介入：已补醒 %d 次仍无进展", wakeCount),
                    "平台已自动补醒 " + wakeCount + " 次（上限 "
                            + watchdogProps.getMaxWakeAttempts() + " 次），会话仍无新消息或产物更新，"
                            + "已停止自动补醒以免继续空转烧 token。\n"
                            + "请打开会话确认状态：直接补一条指令，或手动清理残留任务后重跑。",
                    userId, sessionId, agentId, "needs-human:" + sessionId));
            return;
        }
        String title = String.format("会话已空闲 %d 分钟，可能已停摆", idleMinutes);
        StringBuilder body = new StringBuilder();
        body.append("智能体下一步判定：").append(describeAction(decision.action)).append('\n');
        if (decision.phase != null && !decision.phase.isBlank()) {
            body.append("阶段：").append(decision.phase).append('\n');
        }
        body.append("平台自动补醒：")
                .append(!autoResumeProperties.isEnabled() ? "已关闭（总开关）"
                        : NEXT_CONTINUE.equals(decision.action) ? "已触发" : "未触发（无法判定应继续）")
                .append("（已补醒 ").append(wakeCount).append('/')
                .append(watchdogProps.getMaxWakeAttempts()).append(" 次）\n");
        // 等人工输入的场景已在上方 hitl-wait 分支提前返回，走到这里的一律是
        // 「平台无法判定该会话应自行继续」的停滞，固定 error 级。
        body.append("平台无法判定该会话应自行继续，可能需要人工接手：打开会话查看进度，或直接补一条指令。");
        alertNotifier.publish(new AlertNotifier.AlertRequest(
                AlertNotifier.LEVEL_ERROR,
                title, body.toString(), userId, sessionId, agentId, "stall:" + sessionId));
    }

    private String describeAction(String action) {
        return switch (action) {
            case NEXT_CONTINUE -> "应继续推进";
            case NEXT_WAIT_HITL -> "等待人工/闸门";
            case NEXT_DONE -> "已完成";
            case NEXT_IDLE -> "已阻塞";
            default -> "无法判定（模型未按要求自报进度）";
        };
    }

    /**
     * 补醒计数递进（包可见，便于单测）。
     *
     * <p>规则：首次见到 / 有实质进展 / 属合法等待 → 从 0 起算；否则在既有计数上累加。
     * 「补醒」这个动作本身不算进展——否则每轮都归零，封顶永远触发不了，会话会
     * 被无限补醒（正是判据放开后必须防住的退化形态）。</p>
     */
    static int computeWakeCount(AgentSessionProgress existing, boolean progressed,
                                boolean legitWait, boolean shouldWake) {
        int base = (existing == null || progressed || legitWait) ? 0 : existing.getWakeCount();
        return shouldWake ? base + 1 : base;
    }

    /**
     * 【平台事实 1】会话是否真的在等人类：最后一条 assistant 消息里有 ASKING 态
     * 工具调用、平台登记表里仍有活闸门，或最后一个 HITL 闸门之后主编再无真实发言。
     *
     * <p>这是「在等人工」的权威信号，取代旧的「尾文本含闸门二字」猜法——后者
     * 双向误判：既把「无闸门未决」误判成等待（2026-09-15 实证死等），也把
     * 「闸门已渲染但登记表为空」误判成不在等。</p>
     *
     * <p>读不到状态一律返回 false（宁可多补醒一次，也不要把真等待的会话锁死；
     * 补醒提示自带「若正在等待请忽略」指令）。</p>
     */
    private boolean waitingForHuman(String agentId, String sessionId, List<Msg> context) {
        for (int i = context.size() - 1; i >= 0; i--) {
            Msg m = context.get(i);
            if (m.getRole() != MsgRole.ASSISTANT) {
                continue;
            }
            for (var block : m.getContent()) {
                if (block instanceof ToolUseBlock t && t.getState() == ToolCallState.ASKING) {
                    return true;
                }
            }
            break; // 只看最后一条 assistant 消息（与框架 askingToolCalls 同口径）
        }
        try {
            List<PendingFormInterruptStore.PendingFormInterrupt> entries =
                    pendingFormInterruptStore.listBySession(agentId, sessionId);
            if (entries != null && !entries.isEmpty()) {
                List<PendingFormInterruptStore.PendingFormInterrupt> live =
                        interruptRegistrar.filterLive(sessionId, entries);
                if (live != null && !live.isEmpty()) {
                    return true;
                }
            }
        } catch (RuntimeException e) {
            log.debug("Progress: pending HITL lookup failed {}: {}", sessionId, e.getMessage());
        }
        // 【平台事实 3】闸门后主编再无真实发言（含"挂起但登记缺失""刚被超时取消"
        // 两种此前漏判形态）——球在主编手里，见 {@link #lastHITLGateAwaitingHuman}。
        return lastHITLGateAwaitingHuman(context);
    }

    /** HITL 闸门类工具（与 HitlRecoveryGuardMiddleware.HITL_TOOLS 同口径；跨包复制）。 */
    private static final List<String> HITL_GATE_TOOLS = List.of("ui_gate", "ui_form_advanced");

    /**
     * 平台注入消息前缀集合：这些 user 角色消息由平台/框架生成，不代表主编真实发言。
     * 与前端 transcriptSync 隐藏集合、HitlRecoveryGuard 恢复指示、reaper 留痕消息、
     * wakeup 种子消息的前缀对齐。
     */
    static final String[] PLATFORM_INJECTED_PREFIXES = {
            "[停滞自检]", "[平台留痕]", "[HITL_RECOVERY]", "[异步任务完成通知]"};

    /**
     * 【平台事实 3】会话的决策权在主编手里且主编尚未回来：最后一个 HITL 闸门
     * 未获 SUCCESS 提交结果（挂起/中断占位），或其 SUCCESS 结果是平台超时取消
     * （{@code [HITL_TIMEOUT]}，非主编决定），且闸门之后没有任何主编真实发言
     * （平台注入的系统消息不算）。
     *
     * <p>覆盖两个此前漏判形态（2026-09-20 main-78d39f79 实证 16:16–17:47 四轮
     * 死循环）：</p>
     * <ol>
     *   <li>闸门挂起但登记缺失（服务端自发 run 渲染且收尾未登记）——ASKING 检查
     *       摸不到（挂起的 ui_gate tool_use 是 RUNNING 非 ASKING）、登记表为空，
     *       watchdog 判"无 pending HITL"反复注入自检，模型反复重渲染闸门；</li>
     *   <li>闸门刚被超时取消——"SUCCESS=已决"口径使等待判定短暂为 false，下一轮
     *       补醒驱动模型重渲染闸门，形成「取消→自检→重渲染→再取消」的慢循环。</li>
     * </ol>
     *
     * <p>语义：主编未表过态时，补醒驱动模型重渲染表单并不能产生主编的决定，只会
     * 烧 token；平台该做的是 hitl-wait 告警提醒人（{@link #maybeAlertStall} 已覆盖）。
     * 主编回来后任意真实发言（含表单提交）即解除该状态。</p>
     *
     * <p>包可见供单测。闸门已获主编真实提交（resume 回填的 SUCCESS 结果或表单
     * 提交消息）时返回 false，不抑制合法推进。</p>
     */
    static boolean lastHITLGateAwaitingHuman(List<Msg> context) {
        int lastGateIndex = -1;
        String lastGateToolCallId = null;
        for (int i = context.size() - 1; i >= 0 && lastGateIndex < 0; i--) {
            Msg m = context.get(i);
            if (m.getRole() != MsgRole.ASSISTANT) {
                continue;
            }
            for (var block : m.getContent()) {
                if (block instanceof ToolUseBlock t
                        && t.getId() != null
                        && HITL_GATE_TOOLS.contains(t.getName())) {
                    lastGateIndex = i;
                    lastGateToolCallId = t.getId();
                    break;
                }
            }
        }
        if (lastGateIndex < 0) {
            return false;
        }
        // 闸门结果状态：SUCCESS=主编已提交（resume 回填）；SUCCESS 但文本为
        // [HITL_TIMEOUT] 是平台超时取消，不算主编决定，落到下方"主编是否回来"扫描。
        if (lastGateToolCallId != null) {
            outer:
            for (int i = lastGateIndex; i < context.size(); i++) {
                Msg m = context.get(i);
                for (ToolResultBlock r : m.getContentBlocks(ToolResultBlock.class)) {
                    if (!lastGateToolCallId.equals(r.getId())
                            || r.getState() != ToolResultState.SUCCESS) {
                        continue;
                    }
                    if (!isTimeoutCancellationResult(r)) {
                        return false; // 主编真实提交过（resume 回填的 SUCCESS 结果）
                    }
                    break outer; // 平台超时取消 → 非主编决定，继续判定
                }
            }
        }
        // 未决或已被超时取消：闸门之后主编再无真实发言 → 球在主编手里。
        for (int i = lastGateIndex + 1; i < context.size(); i++) {
            Msg m = context.get(i);
            if (m.getRole() != MsgRole.USER) {
                continue;
            }
            String text = m.getTextContent();
            if (text == null || text.isBlank()) {
                continue;
            }
            String trimmed = text.stripLeading();
            boolean injected = false;
            for (String prefix : PLATFORM_INJECTED_PREFIXES) {
                if (trimmed.startsWith(prefix)) {
                    injected = true;
                    break;
                }
            }
            if (!injected) {
                return false; // 主编回来过（真实发言/表单提交）→ 正常推进判定
            }
        }
        return true;
    }

    /** SUCCESS 结果是否为平台超时取消（reaper 以 [HITL_TIMEOUT] 前缀落结果文本）。 */
    private static boolean isTimeoutCancellationResult(ToolResultBlock result) {
        for (var block : result.getOutput()) {
            if (block instanceof TextBlock tb && tb.getText() != null
                    && tb.getText().startsWith("[HITL_TIMEOUT]")) {
                return true;
            }
        }
        return false;
    }

    /**
     * 【平台事实 2】本会话在别处仍有活跃 run（租约存在）。
     *
     * <p>{@link SessionActivityTracker} 只覆盖本进程；跨实例或崩溃残留的 run 由
     * 租约表兜住——有租约就说明有人在跑（僵尸由 {@code RunSilenceDetector} 判死清理），
     * 此时补醒只会撞上同会话并发 run 的 409 互斥。</p>
     */
    private boolean hasActiveLease(String sessionId) {
        try {
            // 单会话存在性查询：原实现 findAll() 全表拉回再内存 anyMatch，
            // 看护每分钟对每个活跃会话各跑一遍 → N 次全表扫描。
            return runLeaseStore.existsBySessionId(sessionId);
        } catch (RuntimeException e) {
            log.debug("Progress: lease query failed {}: {}", sessionId, e.getMessage());
            return false;
        }
    }

    private boolean canWakeAgain(AgentSessionProgress existing) {
        Instant last = existing == null ? null : existing.getLastStallWakeAt();
        return last == null
                || Duration.between(last, Instant.now()).toMinutes() >= watchdogProps.getWakeCooldownMinutes();
    }

    /** inbox 队列目录存在且仍有可消费条目 → true（这类会话本就有 InboxWatchdog 兜底）。 */
    private boolean inboxHasPending(String sessionId) {
        Path queues = sessionWorkspaceManager.getWorkspaceRoot()
                .resolve(com.tipdm.agentplatform.config.AgentScopeWakeupConfig.SHARED_BUS_ROOT)
                .resolve("queues");
        if (!Files.isDirectory(queues)) {
            return false;
        }
        try (Stream<Path> dirs = Files.list(queues)) {
            return dirs.filter(Files::isDirectory)
                    .filter(p -> p.getFileName().toString().startsWith(INBOX_PREFIX + sessionId))
                    .anyMatch(dir -> {
                        try (Stream<Path> files = Files.list(dir)) {
                            return files.anyMatch(f -> !KEEP_FILE.equals(f.getFileName().toString()));
                        } catch (IOException e) {
                            return false;
                        }
                    });
        } catch (IOException e) {
            return false;
        }
    }

    private String extractProgressLine(String tail) {
        for (String line : tail.split("\n")) {
            if (line.contains("[进度]")) {
                return line.length() > 500 ? line.substring(0, 500) : line;
            }
        }
        return null;
    }

    private String lastMessageTimestamp(List<Msg> context) {
        for (int i = context.size() - 1; i >= 0; i--) {
            String ts = context.get(i).getTimestamp();
            if (ts != null && !ts.isBlank()) {
                return ts;
            }
        }
        return null;
    }

    private Instant parseTs(String value) {
        if (value == null) {
            return null;
        }
        try {
            return Instant.parse(value);
        } catch (Exception ignored) {
            // fallthrough
        }
        try {
            String normalized = value.replace(' ', 'T');
            return LocalDateTime.parse(normalized).atZone(ZoneId.systemDefault()).toInstant();
        } catch (Exception ignored) {
            return null;
        }
    }

    /** 轻量封装：内部仓储缺省值处理。 */
    private static final class SessionProgressRepositoryFacade {
        private final AgentSessionProgressRepository repo;

        private SessionProgressRepositoryFacade(AgentSessionProgressRepository repo) {
            this.repo = repo;
        }

        public AgentSessionProgress findByAgentIdAndSessionId(String a, String s) {
            return repo.findByAgentIdAndSessionId(a, s).orElse(null);
        }

        public void upsert(UUID id, String agentId, String sessionId, String userId,
                           String phase, String nextAction, String progressLine, String lastText,
                           Instant activeAt, Instant lastStallWakeAt,
                           int wakeCount, Instant lastProgressAt, boolean needsHuman) {
            repo.upsert(id, agentId, sessionId, userId, phase, nextAction,
                    progressLine, lastText, activeAt, lastStallWakeAt,
                    wakeCount, lastProgressAt, needsHuman);
        }
    }

    /** 解析结果：阶段标签 + next_action 分类。 */
    public record NextActionDecision(String phase, String action) {
    }
}
