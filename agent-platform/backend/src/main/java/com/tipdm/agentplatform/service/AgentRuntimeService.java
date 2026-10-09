package com.tipdm.agentplatform.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ThinkingBlock;
import io.agentscope.core.message.ToolCallState;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.state.AgentState;
import io.agentscope.harness.agent.HarnessAgent;
import com.tipdm.agentplatform.domain.AgentConfig;
import com.tipdm.agentplatform.repository.AgentSessionOwnerRepository;
import com.tipdm.agentplatform.harness.SessionActivityTracker;
import com.tipdm.agentplatform.harness.SessionRunStopper;
import com.tipdm.agentplatform.domain.AgentSessionOwner;
import com.tipdm.agentplatform.web.dto.RuntimeDtos.SessionInfo;
import com.tipdm.agentplatform.web.dto.RuntimeDtos.SessionTranscriptResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 会话管理服务：保留 AgentScope 会话列表查询和会话清理功能。
 *
 * <p>运行时交互（SSE 流式对话、HITL 恢复、表单提交等）已迁移至 AG-UI 标准协议，
 * 通过框架自动暴露的 POST /agui/run/{agentId} 端点提供。</p>
 *
 * <p>本服务仅负责会话元数据查询和会话清理。</p>
 *
 * <p>会话按 (userId, sessionId) 分区存储：userId 取自调用端解析的真实用户
 * （只认 JWT，见 {@link com.tipdm.agentplatform.web.auth.JwtInterceptor#resolveUserId}），
 * 不再使用按 Agent 共享的 {@code web:{agentId}} 命名空间，避免终端用户间会话串扰。</p>
 */
@Service
public class AgentRuntimeService {

    private static final Logger log = LoggerFactory.getLogger(AgentRuntimeService.class);

    private final AgentAssemblyService assemblyService;
    private final SessionWorkspaceManager sessionWorkspaceManager;
    private final SessionOwnerService sessionOwnerService;
    private final SessionActivityTracker sessionActivityTracker;
    private final PendingFormInterruptStore pendingFormInterruptStore;
    private final SessionCleanupService sessionCleanupService;
    private final ObjectMapper objectMapper;

    public AgentRuntimeService(AgentAssemblyService assemblyService,
                               SessionWorkspaceManager sessionWorkspaceManager,
                               SessionOwnerService sessionOwnerService,
                               SessionActivityTracker sessionActivityTracker,
                               PendingFormInterruptStore pendingFormInterruptStore,
                               SessionCleanupService sessionCleanupService,
                               ObjectMapper objectMapper) {
        this.assemblyService = assemblyService;
        this.sessionWorkspaceManager = sessionWorkspaceManager;
        this.sessionOwnerService = sessionOwnerService;
        this.sessionActivityTracker = sessionActivityTracker;
        this.pendingFormInterruptStore = pendingFormInterruptStore;
        this.sessionCleanupService = sessionCleanupService;
        this.objectMapper = objectMapper;
    }

    public List<SessionInfo> listSessions(AgentConfig config, String userId, boolean includeArchived) {
        String agentId = config.getId().toString();
        // 快速路径：单条 SQL（归属表 JOIN 状态库）拿齐列表字段，不加载整份 agent_state。
        // 任何异常（如 state_data 非法 JSON 导致的 ::jsonb 转换失败）都回退旧的全量扫描。
        try {
            List<SessionInfo> fast = listSessionsFast(config, userId, agentId, includeArchived);
            if (fast != null) {
                fast.sort(SESSION_ORDER);
                return fast;
            }
        } catch (Exception ex) {
            log.warn("Fast session listing failed, fall back to full state scan: agent={}", agentId, ex);
        }
        List<SessionInfo> sessions = legacyListSessions(config, userId, agentId, includeArchived);
        sessions.sort(SESSION_ORDER);
        return sessions;
    }

    private static final java.util.Comparator<SessionInfo> SESSION_ORDER = (a, b) -> {
        if (a.updatedAt() == null || b.updatedAt() == null) {
            return a.sessionId().compareTo(b.sessionId());
        }
        return b.updatedAt().compareTo(a.updatedAt());
    };

    /**
     * 会话列表快速路径。
     *
     * <p>旧实现逐会话 {@code stateStore.get(...)} 把整份 {@code agent_state}（实测单条
     * 300–640KB）拉回 Java 反序列化，只为取 summary / 标题 / 最后更新时间；会话一多，
     * 每次列表请求都要解析数 MB JSON，而前端（侧栏树 + 聊天列 + 各类事件刷新）会
     * 频繁触发，是 {@code GET /sessions} 慢的直接原因。现在常规情况全部由 SQL 提供，
     * 仅对「还没有自动标题」的会话回退全量加载（首次列出后 setAutoTitle 即持久化，
     * 之后不再触发）。</p>
     *
     * @return 会话列表；查询本身抛异常时由调用方回退（返回值不会是 null）
     */
    private List<SessionInfo> listSessionsFast(AgentConfig config, String userId,
                                               String agentId, boolean includeArchived) {
        List<AgentSessionOwnerRepository.SessionSummaryRow> rows =
                sessionOwnerService.listSummaries(agentId, userId, includeArchived);
        // 没有 agent_state 但仍有在途 run lease 的会话，也要立即展示。
        List<SessionInfo> sessions = new ArrayList<>(rows.size());
        List<AgentSessionOwnerRepository.SessionSummaryRow> untitled = null;
        for (AgentSessionOwnerRepository.SessionSummaryRow row : rows) {
            String title = row.getTitle();
            if (row.getStateUpdatedAt() == null) {
                sessions.add(new SessionInfo(row.getSessionId(), null,
                        row.getLeaseUpdatedAt().toInstant(),
                        row.getArchivedAt() == null ? null : row.getArchivedAt().toInstant(),
                        title == null || title.isBlank() ? "正在分析…" : title));
                continue;
            }
            if (title == null || title.isBlank()) {
                if (untitled == null) {
                    untitled = new ArrayList<>();
                }
                untitled.add(row);
            } else {
                sessions.add(new SessionInfo(row.getSessionId(), row.getSummary(),
                        row.getStateUpdatedAt() == null ? null : row.getStateUpdatedAt().toInstant(),
                        row.getArchivedAt() == null ? null : row.getArchivedAt().toInstant(),
                        title));
            }
        }
        if (untitled != null) {
            // 无标题会话才回退全量加载：提取首条用户消息做标题并持久化（与旧逻辑一致）
            HarnessAgent agent = assemblyService.requireAssembled(config);
            for (AgentSessionOwnerRepository.SessionSummaryRow row : untitled) {
                String sessionId = row.getSessionId();
                try {
                    var state = agent.getStateStore()
                            .get(userId, sessionId, "agent_state", AgentState.class)
                            .orElse(null);
                    if (state == null) {
                        continue;
                    }
                    String title = sessionTitle(state);
                    if (title != null) {
                        sessionOwnerService.setAutoTitle(agentId, sessionId, userId, title);
                    }
                    sessions.add(new SessionInfo(sessionId, row.getSummary(),
                            row.getStateUpdatedAt() == null ? null : row.getStateUpdatedAt().toInstant(),
                            row.getArchivedAt() == null ? null : row.getArchivedAt().toInstant(),
                            title));
                } catch (Exception ex) {
                    log.warn("Failed to load state for session " + sessionId, ex);
                }
            }
        }
        return sessions;
    }

    /**
     * 旧的全量扫描实现（保留作快速路径的兜底）：逐会话加载完整 agent_state。
     * 仅在快速查询抛异常时使用——行为与 2026-09-17 之前的版本一致。
     */
    private List<SessionInfo> legacyListSessions(AgentConfig config, String userId,
                                                 String agentId, boolean includeArchived) {
        HarnessAgent agent = assemblyService.requireAssembled(config);
        // 状态库按 (userId, sessionId) 全局分区、不区分智能体；按智能体过滤
        // 依赖 agent_session_owners 归属表，避免把其它智能体的会话混进列表。
        // 已归档会话只在 includeArchived=true 时返回（前端据此分「最近 / 已归档」两组）。
        List<AgentSessionOwner> owners = sessionOwnerService.ownersOf(agentId, userId, includeArchived);
        List<SessionInfo> sessions = new ArrayList<>();
        for (AgentSessionOwner owner : owners) {
            String sessionId = owner.getSessionId();
            String summary = null;
            Instant updatedAt = null;
            try {
                var state = agent.getStateStore()
                        .get(userId, sessionId, "agent_state", AgentState.class)
                        .orElse(null);
                if (state != null) {
                    // AgentScope 的 summary 是上下文压缩摘要，不是适合展示在侧栏的会话标题。
                    // 标题优先从首条用户消息提取，避免新会话和已发生压缩的会话都显示为“未命名”。
                    summary = state.getSummary();
                    String title = owner.getTitle();
                    if (title == null || title.isBlank()) {
                        title = sessionTitle(state);
                        if (title != null) {
                            sessionOwnerService.setAutoTitle(agentId, sessionId, userId, title);
                        }
                    }
                    List<Msg> context = state.getContext();
                    updatedAt = context == null ? null : context.stream()
                            .map(Msg::getTimestamp)
                            .filter(t -> t != null)
                            .map(this::parseTimestamp)
                            .filter(java.util.Objects::nonNull)
                            .max(Instant::compareTo)
                            .orElse(null);
                    sessions.add(new SessionInfo(sessionId, summary, updatedAt, owner.getArchivedAt(), title));
                } else {
                    // 有归属记录但状态已清理的会话不再展示（如 clear 后异常残留）
                    log.debug("Session state missing, skip: agent={}, session={}", agentId, sessionId);
                }
            } catch (Exception ex) {
                log.warn("Failed to load state for session " + sessionId, ex);
            }
        }
        return sessions;
    }

    public void setTitle(AgentConfig config, String userId, String sessionId, String title) {
        if (title == null || title.isBlank()) {
            throw new IllegalArgumentException("title must not be blank");
        }
        sessionOwnerService.setManualTitle(config.getId().toString(), sessionId, userId, title);
    }

    /**
     * 从会话第一轮对话生成稳定、无需额外模型调用的短标题。
     * 优先使用首条用户文本；若历史数据没有 user 消息，则回退到首条文本，
     * 最后才使用状态摘要的首行（兼容没有可读消息的旧状态）。
     */
    private String sessionTitle(AgentState state) {
        String firstUser = firstText(state.getContext(), "user");
        if (firstUser != null) {
            return shortenTitle(firstUser);
        }
        String firstText = firstText(state.getContext(), null);
        if (firstText != null) {
            return shortenTitle(firstText);
        }
        String summary = state.getSummary();
        if (summary == null || summary.isBlank()) {
            return null;
        }
        String firstLine = summary.lines().map(String::strip).filter(s -> !s.isBlank()).findFirst().orElse(null);
        return firstLine == null ? null : shortenTitle(firstLine);
    }

    private String firstText(List<Msg> context, String role) {
        if (context == null) {
            return null;
        }
        for (Msg message : context) {
            if (role != null && (message.getRole() == null || !role.equalsIgnoreCase(message.getRole().name()))) {
                continue;
            }
            if (message.getContent() == null) {
                continue;
            }
            for (ContentBlock block : message.getContent()) {
                if (block instanceof TextBlock textBlock && textBlock.getText() != null
                        && !textBlock.getText().isBlank()) {
                    return textBlock.getText().strip();
                }
            }
        }
        return null;
    }

    private String shortenTitle(String text) {
        String normalized = text.replaceAll("\\s+", " ").strip();
        if (normalized.length() <= 40) {
            return normalized;
        }
        return normalized.substring(0, 40).stripTrailing() + "…";
    }

    /**
     * 清理会话：Postgres 状态与会话产物目录（runtimes/{agentId}/{sessionId}）联动删除。
     *
     * <p>框架的 {@code clearContext} 仅清空上下文并保留状态行，会话仍会出现在列表中；
     * 这里在清空后追加 {@code stateStore.delete} 彻底删除状态行，使会话列表与产物目录同步消失。
     * 归属记录（agent_session_owner）一并删除。</p>
     *
     * <p>2026-09-19 补齐兜底清理链（{@link SessionCleanupService}）：agui_events、
     * agent_session_progress、session_alert_push、agent_session_extensions 此前
     * 全部残留（实测「会话删除不彻底」，且 inbox 残留让 InboxWatchdog 每 30 秒 WARN）。
     * 兜底链每项独立容错，某项失败不影响其余。</p>
     */
    public void clearSession(AgentConfig config, String userId, String sessionId) {
        HarnessAgent agent = assemblyService.requireAssembled(config);
        String agentId = config.getId().toString();
        // 先停掉在跑的 run 再删：删完状态行后，那个 run 结束时的 CAS 回写必然失败
        // （2026-09-11 12:29 实测 500: Failed to get versioned state）。
        SessionRunStopper.stopIfRunning(agent, sessionActivityTracker, userId, sessionId);
        // 目录（含子智能体会话目录）在删状态行**之前**清理：子会话血缘取自父会话状态里的
        // 框架 spawn registry，状态行一删就查不到血缘，子目录会变成孤儿。
        sessionWorkspaceManager.deleteSessionDir(agentId, userId, sessionId);
        // 先删状态行再清上下文：clearContext 内部会反序列化已有状态做 CAS 保存，
        // 若状态 JSON 已损坏（如抽象类型 State 无法实例化）会直接抛异常，
        // 先删后 clearContext 最多写回一条空状态，随后再删即可彻底清除。
        agent.getStateStore().delete(userId, sessionId);
        try {
            agent.clearContext(userId, sessionId);
        } catch (Exception e) {
            log.warn("clearContext failed (state already deleted), session={}: {}", sessionId, e.getMessage());
        }
        // clearContext 成功时可能写回一条空状态，再删一次确保彻底清除
        agent.getStateStore().delete(userId, sessionId);
        sessionOwnerService.deleteSession(config.getId().toString(), sessionId);
        // 会话域各表的兜底清理（agui_events / progress / alert_push / extensions），
        // 内部逐项容错，失败只告警不中断删除流程。
        sessionCleanupService.purgeSessionData(config.getId().toString(), sessionId);
        // 内存里的待续填表单登记随会话一并作废：否则同一 sessionId 被复用（前端沿用 URL）
        // 时，旧的 interrupt 登记会让前端拿到一张已失效的表单。
        pendingFormInterruptStore.clear(agentId, userId, sessionId);
        log.info("Cleared session: agent={}, user={}, session={}", config.getId(), userId, sessionId);
    }

    /**
     * 解卡会话：清除可能遗留的 ASKING/interrupt 运行态，但保留会话归属、
     * 会话 ID 以及 runtimes 下的产物目录。下一次发送消息即可在同一会话 ID
     * 上创建全新的上下文。用于进程重启后框架仍报告“Agent is paused”时自愈。
     */
    /**
     * 中断某会话正在跑的 run（工作台「暂停任务」用）。
     *
     * <p>与 {@link #clearSession} 的区别是这里**只停 run、不删任何东西**：会话状态行、
     * 归属记录、产物目录全部保留，用户「继续」时在原会话上再发一条消息即可续跑。
     * 复用的正是清会话前那套 {@link SessionRunStopper#stopIfRunning}（框架
     * {@code HarnessAgent.interrupt(userId, sessionId)} 会按中断路径收尾并自己落一次状态）。</p>
     *
     * <p>幂等：会话空闲（run 已结束 / 只是在等 HITL 表单）时是静默 no-op，返回 false。</p>
     *
     * @return 是否确实发出了中断
     */
    public boolean interruptSession(AgentConfig config, String userId, String sessionId) {
        HarnessAgent agent = assemblyService.requireAssembled(config);
        boolean stopped = SessionRunStopper.stopIfRunning(agent, sessionActivityTracker, userId, sessionId);
        log.info("Interrupt session: agent={}, user={}, session={}, stopped={}",
                config.getId(), userId, sessionId, stopped);
        return stopped;
    }

    public void recoverSession(AgentConfig config, String userId, String sessionId) {
        HarnessAgent agent = assemblyService.requireAssembled(config);
        AgentState snapshot = agent.getStateStore()
                .get(userId, sessionId, "agent_state", AgentState.class)
                .orElse(null);
        try {
            agent.clearContext(userId, sessionId);
        } finally {
            agent.getStateStore().delete(userId, sessionId);
            if (snapshot != null) {
                // 保留历史消息，但移除无法再恢复的陈旧 ASKING 工具调用。
                List<Msg> sanitized = snapshot.getContext() == null ? List.of() : snapshot.getContext().stream()
                        .map(this::removeStaleAskingCalls)
                        .toList();
                AgentState restored = AgentState.builder()
                        .sessionId(sessionId)
                        .userId(userId)
                        .summary(snapshot.getSummary())
                        .context(sanitized)
                        .replyId(null)
                        .curIter(0)
                        .shutdownInterrupted(false)
                        .permissionContext(snapshot.getPermissionContext())
                        .toolContext(snapshot.getToolContext())
                        .tasksContext(snapshot.getTasksContext())
                        .planModeContext(snapshot.getPlanModeContext())
                        .build();
                agent.getStateStore().save(userId, sessionId, "agent_state", restored);
            }
        }
        log.info("Recovered stuck session: agent={}, user={}, session={}", config.getId(), userId, sessionId);
    }

    private Msg removeStaleAskingCalls(Msg message) {
        List<ContentBlock> content = message.getContent();
        if (content == null || content.isEmpty()) {
            return message;
        }
        List<ContentBlock> cleaned = content.stream()
                .filter(block -> !(block instanceof ToolUseBlock tool && tool.getState() == ToolCallState.ASKING))
                .toList();
        return cleaned.size() == content.size() ? message : message.withContent(cleaned);
    }

    /**
     * 归档 / 取消归档会话。
     *
     * <p>与 {@link #clearSession} 的分工：归档只动归属表的 {@code archived_at}，
     * 状态行与产物目录 {@code runtimes/{agentId}/{sessionId}} 全部保留，取消归档即可恢复；
     * clear 才做不可逆清除。因此归档不要求智能体已装配——只查归属表，装配失败的
     * 智能体也能管理自己的会话列表。</p>
     */
    public void setArchived(AgentConfig config, String userId, String sessionId, boolean archived) {
        sessionOwnerService.setArchived(config.getId().toString(), sessionId, userId, archived);
        log.info("Session archived={}: agent={}, user={}, session={}",
                archived, config.getId(), userId, sessionId);
    }

    /**
     * 返回某会话的持久化转录（消息上下文），供前端增量同步后台唤醒续跑产生的段落。
     *
     * <p>会话按 (userId, sessionId) 分区读取，与 {@link #listSessions} 使用同一
     * state store key（agent_state）；会话不存在时返回空列表。</p>
     *
     * <p><b>Compaction 解耦</b>：state.context 在框架 Compaction 触发后会塌缩为
     * {@code [摘要消息] + 保留尾部}，早期对话从模型上下文中消失——若直接返回它，
     * 用户在界面上就会"失去"压缩前的历史（2026-09-12 教材会话实测）。检测到压缩
     * 摘要消息时，改为「jsonl 会话审计（框架每轮全量追加）重建完整历史 + state 中
     * 压缩后新增的消息」按消息 id 去重拼接；审计文件缺失/解析失败则回退原实现。</p>
     */
    public SessionTranscriptResponse transcript(AgentConfig config, String userId, String sessionId) {
        HarnessAgent agent = assemblyService.requireAssembled(config);
        List<Msg> context = agent.getStateStore()
                .get(userId, sessionId, "agent_state", AgentState.class)
                .map(AgentState::getContext)
                .orElse(List.of());
        if (context == null) {
            context = List.of();
        }
        boolean compacted = context.stream()
                .anyMatch(m -> m.getId() != null
                        && m.getId().startsWith(COMPACTION_SUMMARY_ID_PREFIX));
        // 转录转换缓存（2026-09-17）：前端 transcriptSync 轮询本接口，长会话每次
        // 都要整趟「Msg→块转换 + 路径脱敏 + tool_result 归位」，纯 CPU 重复劳动。
        // 结构指纹未变（无追加/压缩/后台工具结果回填）时直接复用上次转换结果。
        String fingerprint = contextFingerprint(context);
        String cacheKey = userId + "|" + sessionId;
        StateTranscriptCache cached;
        synchronized (stateTranscriptCache) {
            cached = stateTranscriptCache.get(cacheKey);
        }
        List<SessionTranscriptResponse.Message> messages;
        if (cached != null && cached.fingerprint().equals(fingerprint)) {
            messages = cached.messages();
        } else {
            // thinking 时长：与上下文中前一条消息的时间差 ≈ 该轮思考+生成耗时（秒）。
            messages = new ArrayList<>(context.size());
            long prevEpochMillis = 0L;
            for (Msg msg : context) {
                long cur = parseEpochMillis(msg.getTimestamp());
                messages.add(toTranscriptMessage(msg, cur - prevEpochMillis));
                prevEpochMillis = cur > 0 ? cur : prevEpochMillis;
            }
            // tool_result 归位：state.context 里 tool result 是独立 role=tool 消息，
            // 前端按单消息配对 tool_call↔tool_result——不归位则恢复的历史里已完成的
            // 工具永远显示 spinner（2026-09-12 实测）。合并进 assistant 消息后与实时流一致。
            messages = foldToolResultsIntoAssistant(messages);
            // 缓存只驻留常规体量（上限见 STATE_TRANSCRIPT_CACHE_MAX_ENTRY_CHARS），
            // 超长转录按次转换、不驻留，避免常驻堆被少数巨型会话钉死。
            long approxChars = 0L;
            for (SessionTranscriptResponse.Message m : messages) {
                for (Map<String, Object> block : m.content()) {
                    for (Object v : block.values()) {
                        if (v instanceof String s) {
                            approxChars += s.length();
                        }
                    }
                }
            }
            if (approxChars <= STATE_TRANSCRIPT_CACHE_MAX_ENTRY_CHARS) {
                synchronized (stateTranscriptCache) {
                    stateTranscriptCache.put(cacheKey,
                            new StateTranscriptCache(fingerprint, messages));
                }
            } else if (oversizedStateTranscripts.add(cacheKey)) {
                log.warn("State transcript {} for session {} is ~{} chars — converted per "
                                + "request but not cached (over the {} char cache-entry limit)",
                        userId, sessionId, approxChars, STATE_TRANSCRIPT_CACHE_MAX_ENTRY_CHARS);
            }
        }
        if (compacted) {
            messages = mergeWithArchivedTranscript(config, sessionId, messages);
        }
        return new SessionTranscriptResponse(sessionId, messages);
    }

    /**
     * state 上下文的结构指纹：消息数 + 末条 id + 逐消息校验和
     * （id/时间戳/块数/块类型/文本长度/工具状态序数）。
     *
     * <p>会话追加、Compaction 塌缩、后台工具结果回填（RUNNING→终态、占位文本→
     * 真实输出）至少会改变其中一项；指纹一致则认为转录未变化。只读 Msg 结构、
     * 不做字符串展开，一趟 O(N) 且远轻于块转换 + 路径脱敏。</p>
     */
    private static String contextFingerprint(List<Msg> context) {
        long acc = 17L;
        for (Msg m : context) {
            acc = acc * 31 + String.valueOf(m.getId()).hashCode();
            acc = acc * 31 + String.valueOf(m.getTimestamp()).hashCode();
            List<ContentBlock> content = m.getContent();
            acc = acc * 31 + (content == null ? 0 : content.size());
            if (content == null) {
                continue;
            }
            for (ContentBlock b : content) {
                acc = acc * 31 + b.getClass().getSimpleName().hashCode();
                if (b instanceof TextBlock t) {
                    acc = acc * 31 + (t.getText() == null ? 0 : t.getText().length());
                } else if (b instanceof ThinkingBlock t) {
                    acc = acc * 31 + (t.getThinking() == null ? 0 : t.getThinking().length());
                } else if (b instanceof ToolUseBlock t) {
                    acc = acc * 31 + (t.getState() == null ? 0 : t.getState().ordinal());
                } else if (b instanceof ToolResultBlock t) {
                    acc = acc * 31 + (t.getState() == null ? 0 : t.getState().ordinal());
                    acc = acc * 31 + (t.getOutput() == null ? 0 : t.getOutput().size());
                }
            }
        }
        Msg last = context.isEmpty() ? null : context.get(context.size() - 1);
        return context.size() + ":" + (last == null ? "-" : String.valueOf(last.getId())) + ":" + acc;
    }

    /** 单条 state 转录缓存项的字符量上限（≈8MB 堆/条）；超过则按次转换不驻留。 */
    private static final long STATE_TRANSCRIPT_CACHE_MAX_ENTRY_CHARS = 4_000_000L;

    private static final int STATE_TRANSCRIPT_CACHE_MAX_ENTRIES = 8;

    private record StateTranscriptCache(String fingerprint,
                                        List<SessionTranscriptResponse.Message> messages) { }

    private final java.util.Map<String, StateTranscriptCache> stateTranscriptCache =
            new java.util.LinkedHashMap<>(STATE_TRANSCRIPT_CACHE_MAX_ENTRIES + 1, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(
                        java.util.Map.Entry<String, StateTranscriptCache> eldest) {
                    return size() > STATE_TRANSCRIPT_CACHE_MAX_ENTRIES;
                }
            };

    /** 超过体量上限、被排除在 state 转录缓存外的会话（只告警一次）。 */
    private final java.util.Set<String> oversizedStateTranscripts =
            java.util.concurrent.ConcurrentHashMap.newKeySet();

    /**
     * 解析消息时间戳为 epoch 秒。
     *
     * <p>框架 {@code Msg.getTimestamp()} 的规范格式是 {@code "yyyy-MM-dd HH:mm:ss.SSS"}
     * （本地时区、无 T/Z，见 Msg.TIMESTAMP_FORMATTER）；转录输出走 ISO 的地方另行处理。
     * 2026-09-12 实测：此前只支持 ISO，导致 thinking 时长恒为 0。</p>
     */
    private static long parseEpochMillis(String timestamp) {
        if (timestamp == null || timestamp.isBlank()) {
            return 0L;
        }
        try {
            return Instant.parse(timestamp).toEpochMilli();
        } catch (Exception ignored) {
            // fallthrough
        }
        try {
            return java.time.LocalDateTime
                    .parse(timestamp.replace(' ', 'T'))
                    .atZone(ZoneId.systemDefault())
                    .toInstant()
                    .toEpochMilli();
        } catch (Exception ignored) {
            return 0L;
        }
    }

    /**
     * 把 role=tool 消息里的 tool_result 块移进持有同名 id tool_call 块的 assistant
     * 消息 content 末尾（块 id 即 toolCallId）；搬空的原消息丢弃。
     */
    private List<SessionTranscriptResponse.Message> foldToolResultsIntoAssistant(
            List<SessionTranscriptResponse.Message> messages) {
        Map<String, SessionTranscriptResponse.Message> assistantByResultId = new HashMap<>();
        for (SessionTranscriptResponse.Message m : messages) {
            if (!"assistant".equals(m.role())) {
                continue;
            }
            for (Map<String, Object> block : m.content()) {
                if ("tool_call".equals(block.get("type")) && block.get("id") != null) {
                    assistantByResultId.put(String.valueOf(block.get("id")), m);
                }
            }
        }
        List<SessionTranscriptResponse.Message> out = new ArrayList<>(messages.size());
        for (SessionTranscriptResponse.Message m : messages) {
            if ("tool".equals(m.role())) {
                List<Map<String, Object>> results = m.content().stream()
                        .filter(b -> "tool_result".equals(b.get("type")))
                        .toList();
                if (!results.isEmpty() && results.size() == m.content().size()) {
                    boolean allFolded = true;
                    for (Map<String, Object> result : results) {
                        SessionTranscriptResponse.Message owner =
                                assistantByResultId.get(String.valueOf(result.get("id")));
                        if (owner != null) {
                            owner.content().add(result);
                        } else {
                            allFolded = false;
                        }
                    }
                    if (allFolded) {
                        continue; // 整条 tool 消息已被搬空，丢弃
                    }
                    // 部分折叠：保留剩余（非 tool_result）块
                    List<Map<String, Object>> remaining = m.content().stream()
                            .filter(b -> !"tool_result".equals(b.get("type"))
                                    || assistantByResultId.get(String.valueOf(b.get("id"))) == null)
                            .toList();
                    out.add(new SessionTranscriptResponse.Message(
                            m.id(), m.role(), m.name(), m.createdAt(), remaining, m.metadata()));
                    continue;
                }
            }
            out.add(m);
        }
        return out;
    }

    /** Compaction 摘要消息的 id 前缀（框架 ConversationCompactor.buildSummaryMessage）。 */
    private static final String COMPACTION_SUMMARY_ID_PREFIX = "__compaction_summary__:";

    private record ArchivedTranscriptCache(long size, long mtimeMillis, long approxChars,
                                           List<SessionTranscriptResponse.Message> messages) { }

    /** 归档解析结果（消息列表 + 解析后字符串量，供缓存驻留预算用）。 */
    private record ParsedArchived(List<SessionTranscriptResponse.Message> messages,
                                  long approxChars) { }

    /**
     * jsonl 解析缓存：前端 transcriptSync 每 5s 轮询，避免反复读盘解析。
     *
     * <p><b>有界（2026-09-17）</b>：常驻内存钉在可预期量级——最多
     * {@link #TRANSCRIPT_CACHE_MAX_ENTRIES} 条，且单条解析后字符串量超过
     * {@link #TRANSCRIPT_CACHE_MAX_ENTRY_CHARS} 的文件<b>不入缓存</b>（只做本次
     * 解析）；所有缓存条目的字符总量超过 {@link #TRANSCRIPT_CACHE_TOTAL_CHARS}
     * 时从最旧条目开始淘汰。此前按「文件 &gt; 8MB 不缓存」一刀切，超大会话的
     * jsonl（可达数十 MB）每轮轮询都全量重读重解析，后端 CPU 与停顿都失控。</p>
     */
    private static final int TRANSCRIPT_CACHE_MAX_ENTRIES = 16;

    /** 单条缓存项（解析后字符串量）上限；超过则不驻留。 */
    private static final long TRANSCRIPT_CACHE_MAX_ENTRY_CHARS = 8_000_000L;

    /** 全部缓存条目的总字符量预算；超限从最旧条目淘汰。 */
    private static final long TRANSCRIPT_CACHE_TOTAL_CHARS = 32_000_000L;

    private final java.util.Map<Path, ArchivedTranscriptCache> archivedTranscriptCache =
            new java.util.LinkedHashMap<>(TRANSCRIPT_CACHE_MAX_ENTRIES + 1, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(
                        java.util.Map.Entry<Path, ArchivedTranscriptCache> eldest) {
                    return size() > TRANSCRIPT_CACHE_MAX_ENTRIES;
                }
            };

    /** 超过体积上限、被排除在缓存外的文件（只告警一次，避免每 5s 刷日志）。 */
    private final java.util.Set<Path> oversizedTranscripts = java.util.concurrent.ConcurrentHashMap.newKeySet();

    /**
     * 用 jsonl 会话审计重建完整历史，并拼上 state 中压缩后新增的消息。
     * 去重键 = 消息 id 与块 id（jsonl 尾部与 state 保留尾部必然重叠）。
     */
    private List<SessionTranscriptResponse.Message> mergeWithArchivedTranscript(
            AgentConfig config, String sessionId,
            List<SessionTranscriptResponse.Message> current) {
        Path archived = locateSessionTranscriptJsonl(config, sessionId);
        if (archived == null) {
            return current;
        }
        List<SessionTranscriptResponse.Message> archivedMsgs = parseArchivedTranscript(archived);
        if (archivedMsgs.isEmpty()) {
            return current;
        }
        // jsonl 里也会被写入压缩摘要消息行（SessionTranscriptWriter 不区分），
        // 与 state 侧同样过滤，避免伪用户气泡混进历史。
        archivedMsgs = archivedMsgs.stream()
                .filter(m -> m.id() == null
                        || !m.id().startsWith(COMPACTION_SUMMARY_ID_PREFIX))
                .toList();
        List<SessionTranscriptResponse.Message> merged = new ArrayList<>(archivedMsgs);
        java.util.Map<String, Integer> indexById = new HashMap<>();
        for (int i = 0; i < merged.size(); i++) {
            indexById.put(merged.get(i).id(), i);
        }
        for (SessionTranscriptResponse.Message m : current) {
            // 压缩摘要消息不进转录（前端也过滤，双保险）
            if (m.id() != null && m.id().startsWith(COMPACTION_SUMMARY_ID_PREFIX)) {
                continue;
            }
            Integer idx = m.id() == null ? null : indexById.get(m.id());
            if (idx != null) {
                // state 版优先：块结构更完整（thinking 独立成块、工具状态准确），
                // 覆盖 jsonl 版（思考拼进正文）
                merged.set(idx, m);
            } else {
                merged.add(m);
                if (m.id() != null) {
                    indexById.put(m.id(), merged.size() - 1);
                }
            }
        }
        log.info("Transcript merged with archive: archived={}, state={}, merged={}",
                archivedMsgs.size(), current.size(), merged.size());
        return merged;
    }

    /**
     * 定位框架 SessionTranscriptWriter 写的 jsonl 会话审计。
     * 实测路径：{@code runtimes/{agentId}/{sessionId}/agents/{agentName}/sessions/{sessionId}.jsonl}
     * （agentName 因 agent 类型而异，按目录扫描不假设名字）。
     */
    private Path locateSessionTranscriptJsonl(AgentConfig config, String sessionId) {
        try {
            Path sessionDir = sessionWorkspaceManager.resolveSessionDir(
                    config.getId().toString(), sessionId);
            Path agentsDir = sessionDir.resolve("agents");
            if (!java.nio.file.Files.isDirectory(agentsDir)) {
                return null;
            }
            try (java.util.stream.Stream<Path> stream = java.nio.file.Files.walk(agentsDir, 3)) {
                return stream
                        .filter(p -> java.nio.file.Files.isRegularFile(p)
                                && p.getFileName().toString().equals(sessionId + ".jsonl"))
                        .findFirst()
                        .orElse(null);
            }
        } catch (Exception e) {
            log.debug("Failed to locate session transcript jsonl for {}: {}", sessionId, e.getMessage());
            return null;
        }
    }

    /**
     * 解析 jsonl 会话审计为转录消息（按文件 size+mtime 缓存）。
     * 行格式（SessionTranscriptWriter）：{@code message}（id/role/content=拼接文本）、
     * {@code tool_use}（parentId 指向消息行，toolCallId/name/input）、
     * {@code tool_result}（parentId 指向 tool_use 行，toolCallId/output）。
     * 后两类归组回 parent 消息的 content 块，与 state 版 transcript 的块形状保持一致。
     */
    private List<SessionTranscriptResponse.Message> parseArchivedTranscript(Path file) {
        try {
            long size = java.nio.file.Files.size(file);
            long mtime = java.nio.file.Files.getLastModifiedTime(file).toMillis();
            // LRU 是有序 map（accessOrder），get/put 必须在同一把锁内，
            // 否则并发轮询会把"刚读到的次序"和"写入"交错，退化成无界增长。
            synchronized (archivedTranscriptCache) {
                ArchivedTranscriptCache cached = archivedTranscriptCache.get(file);
                if (cached != null && cached.size() == size && cached.mtimeMillis() == mtime) {
                    return cached.messages();
                }
            }
            ParsedArchived parsed = doParseArchivedTranscript(file);
            if (parsed.approxChars() <= TRANSCRIPT_CACHE_MAX_ENTRY_CHARS) {
                synchronized (archivedTranscriptCache) {
                    archivedTranscriptCache.put(file, new ArchivedTranscriptCache(
                            size, mtime, parsed.approxChars(), parsed.messages()));
                    evictArchivedCacheOverBudget();
                }
            } else if (oversizedTranscripts.add(file)) {
                log.warn("Session transcript {} parses to ~{} chars — parsed per request but not "
                                + "cached (over the {} char cache-entry limit)",
                        file, parsed.approxChars(), TRANSCRIPT_CACHE_MAX_ENTRY_CHARS);
            }
            return parsed.messages();
        } catch (Exception e) {
            log.warn("Failed to parse session transcript archive {}: {}", file, e.getMessage());
            return List.of();
        }
    }

    /** 必须在持有 {@code archivedTranscriptCache} 锁时调用：按总字符预算淘汰最旧条目。 */
    private void evictArchivedCacheOverBudget() {
        long total = 0L;
        for (ArchivedTranscriptCache c : archivedTranscriptCache.values()) {
            total += c.approxChars();
        }
        while (total > TRANSCRIPT_CACHE_TOTAL_CHARS && archivedTranscriptCache.size() > 1) {
            Path eldest = archivedTranscriptCache.keySet().iterator().next();
            total -= archivedTranscriptCache.remove(eldest).approxChars();
        }
    }

    /**
     * 旧 jsonl 平铺思考的启发式判据（2026-09-12，教材会话 17/17 候选实测校准）：
     * assistant 正文以英文推理句式开头（第一人称推演/决策口吻）。真实回复是中文
     * 叙事或结构化输出，不会命中；且仅当同消息随后归组了 tool_use 才最终定案
     * （见 legacyThinkingMessages 清算逻辑），双重保护避免误伤。
     */
    private static final java.util.regex.Pattern LEGACY_THINKING_PREFIX =
            java.util.regex.Pattern.compile(
                    "^(The user|I need|I should|Let me|Now I|First|Next|So I|My plan|I'll|I must|Okay|Alright)\\b.*",
                    java.util.regex.Pattern.CASE_INSENSITIVE | java.util.regex.Pattern.DOTALL);

    private static boolean looksLikeLegacyThinking(String text) {
        if (text == null || text.isBlank()) {
            return false;
        }
        return LEGACY_THINKING_PREFIX.matcher(text.strip()).matches();
    }

    private ParsedArchived doParseArchivedTranscript(Path file)
            throws java.io.IOException {
        // entry 行 id → 已构建的消息；tool_use 行 id → 其 toolCallId 与所属消息
        Map<String, SessionTranscriptResponse.Message> messageByEntryId = new HashMap<>();
        // 启发式命中的疑似平铺思考消息（entryId → 消息），tool_use 归组确认后定案
        Map<String, SessionTranscriptResponse.Message> legacyThinkingMessages = new HashMap<>();
        record PendingTool(String toolCallId, SessionTranscriptResponse.Message owner) { }
        Map<String, PendingTool> toolUseByEntryId = new HashMap<>();
        List<SessionTranscriptResponse.Message> ordered = new ArrayList<>();
        double prevTs = 0d;
        // 解析后字符串量（缓存驻留预算用）：thinking/text/input/output 累计
        long approxChars = 0L;

        for (String line : java.nio.file.Files.readAllLines(file)) {
            if (line.isBlank()) {
                continue;
            }
            Map<String, Object> entry;
            try {
                entry = objectMapper.readValue(line,
                        new com.fasterxml.jackson.core.type.TypeReference<Map<String, Object>>() { });
            } catch (Exception e) {
                log.debug("Skipping unparsable transcript line: {}", e.getMessage());
                continue;
            }
            String type = String.valueOf(entry.get("type"));
            String entryId = String.valueOf(entry.get("id"));
            double ts = entry.get("timestamp") instanceof Number n ? n.doubleValue() : 0d;
            String createdAt = Instant.ofEpochSecond((long) ts).toString();
            long durationMillis = prevTs > 0 && ts > prevTs
                    ? Math.round((ts - prevTs) * 1000) : 0L;
            prevTs = ts;
            if ("message".equals(type)) {
                String role = String.valueOf(entry.get("role")).toLowerCase();
                String text = String.valueOf(entry.get("content"));
                // thinking 与正文分离（框架 SessionTranscriptWriter 2026-09-12 起分字段
                // 保存）。旧 jsonl 无 thinking 字段：若本消息后续（同 entry 归组前无法
                // 预知）带工具调用且正文以英文思考句式开头，用启发式把整段正文判为思考。
                // 判据经实测校准：教材会话 17/17 候选全部含工具调用、零误伤——旧数据
                // 里"思考"被框架拼进 content，特征是 assistant + 首块英文推理口吻 +
                // 同消息有 tool_use；真正的中文叙事回复不以这些英文短语开头。
                String thinking = entry.get("thinking") instanceof String s
                        && !s.isBlank() ? s : null;
                String legacyThinking = null;
                if (thinking == null && "assistant".equals(role)
                        && looksLikeLegacyThinking(text)) {
                    // 疑似旧格式平铺思考;需等 tool_use 归组确认(确认逻辑见循环末尾清算)
                    legacyThinking = text;
                    text = "";
                }
                List<Map<String, Object>> blocks = new ArrayList<>();
                String effectiveThinking = thinking != null ? thinking : legacyThinking;
                if (effectiveThinking != null) {
                    approxChars += effectiveThinking.length();
                    Map<String, Object> thinkingBlockMap = new HashMap<>();
                    thinkingBlockMap.put("type", "thinking");
                    thinkingBlockMap.put("id", entryId);
                    thinkingBlockMap.put("thinking",
                            PathDisclosureSanitizer.sanitize(effectiveThinking));
                    thinkingBlockMap.put("createdAt", createdAt);
                    if (durationMillis > 0) {
                        thinkingBlockMap.put("durationSeconds",
                                Math.max(1, (int) Math.ceil(durationMillis / 1000.0)));
                    }
                    blocks.add(thinkingBlockMap);
                }
                if (text != null && !text.isBlank()) {
                    Map<String, Object> textBlockMap = new HashMap<>();
                    textBlockMap.put("type", "text");
                    textBlockMap.put("id", entryId);
                    textBlockMap.put("text", PathDisclosureSanitizer.sanitize(text));
                    textBlockMap.put("createdAt", createdAt);
                    blocks.add(textBlockMap);
                }
                if (blocks.isEmpty()) {
                    continue;
                }
                SessionTranscriptResponse.Message message = new SessionTranscriptResponse.Message(
                        entryId, role, null, createdAt, blocks, null);
                messageByEntryId.put(entryId, message);
                ordered.add(message);
                if (legacyThinking != null) {
                    legacyThinkingMessages.put(entryId, message);
                }
            } else if ("tool_use".equals(type)) {
                String parentId = String.valueOf(entry.get("parentId"));
                SessionTranscriptResponse.Message owner = messageByEntryId.get(parentId);
                if (owner == null) {
                    continue;
                }
                // tool_use 归组到该消息 → 启发式确认:平铺内容确为思考
                legacyThinkingMessages.remove(parentId);
                String toolCallId = String.valueOf(entry.get("toolCallId"));
                String inputJson = PathDisclosureSanitizer.sanitize(
                        objectMapper.writeValueAsString(entry.get("input")));
                approxChars += inputJson.length();
                Map<String, Object> block = new HashMap<>();
                block.put("type", "tool_call");
                block.put("id", toolCallId);
                block.put("name", String.valueOf(entry.get("name")));
                block.put("input", inputJson);
                block.put("state", "finished");
                block.put("createdAt", createdAt);
                owner.content().add(block);
                toolUseByEntryId.put(entryId, new PendingTool(toolCallId, owner));
            } else if ("tool_result".equals(type)) {
                String parentId = String.valueOf(entry.get("parentId"));
                PendingTool pending = toolUseByEntryId.get(parentId);
                if (pending == null) {
                    continue;
                }
                Map<String, Object> block = new HashMap<>();
                block.put("type", "tool_result");
                block.put("id", pending.toolCallId());
                block.put("name", String.valueOf(entry.get("name")));
                Object output = entry.get("output");
                String outputText = PathDisclosureSanitizer.sanitize(
                        output == null ? "" : String.valueOf(output));
                approxChars += outputText.length();
                block.put("output", outputText);
                block.put("state", "success");
                block.put("createdAt", createdAt);
                pending.owner().content().add(block);
            }
        }
        // 启发式清算:没有任何 tool_use 归组的候选,是真正的英文回复（误伤保护），
        // 把 thinking 块退回 text 块
        for (java.util.Map.Entry<String, SessionTranscriptResponse.Message> e
                : legacyThinkingMessages.entrySet()) {
            SessionTranscriptResponse.Message msg = e.getValue();
            java.util.Iterator<Map<String, Object>> it = msg.content().iterator();
            String restored = null;
            while (it.hasNext()) {
                Map<String, Object> block = it.next();
                if ("thinking".equals(block.get("type"))) {
                    restored = String.valueOf(block.get("thinking"));
                    it.remove();
                    break;
                }
            }
            if (restored != null) {
                Map<String, Object> textBlock = new HashMap<>();
                textBlock.put("type", "text");
                textBlock.put("id", msg.id());
                textBlock.put("text", restored);
                textBlock.put("createdAt", msg.createdAt());
                msg.content().add(0, textBlock);
            }
        }
        return new ParsedArchived(ordered, approxChars);
    }

    private SessionTranscriptResponse.Message toTranscriptMessage(Msg msg, long durationMillis) {
        String role = msg.getRole() == null ? "unknown" : msg.getRole().name().toLowerCase();
        String createdAt = normalizeTranscriptTimestamp(msg.getTimestamp());
        List<Map<String, Object>> content = new ArrayList<>();
        for (ContentBlock block : msg.getContent()) {
            Map<String, Object> out = toTranscriptBlock(block, msg.getId(), createdAt, durationMillis);
            if (out != null) {
                content.add(out);
            }
        }
        // 透传 synthetic 标记供前端静默渲染系统注入消息（任务投递/HITL 恢复/运维补发）。
        // 只复制标记本身，不整包透传历史消息元数据。
        Map<String, Object> metadata = null;
        if (msg.getMetadata() != null
                && Boolean.TRUE.equals(msg.getMetadata().get(Msg.METADATA_SYNTHETIC))) {
            metadata = Map.of("synthetic", true);
        }
        return new SessionTranscriptResponse.Message(
                msg.getId(), role, msg.getName(), createdAt, content, metadata);
    }

    /** 把 AgentScope ContentBlock 转成前端 AG-UI Msg 的块形状；不支持的块返回 null（跳过）。 */
    private Map<String, Object> toTranscriptBlock(
            ContentBlock block, String msgId, String createdAt, long durationMillis) {
        if (block instanceof TextBlock textBlock) {
            Map<String, Object> out = new HashMap<>();
            out.put("type", "text");
            out.put("id", msgId);
            out.put("text", PathDisclosureSanitizer.sanitize(
                    textBlock.getText() == null ? "" : textBlock.getText()));
            out.put("createdAt", createdAt);
            return out;
        }
        if (block instanceof ThinkingBlock thinkingBlock) {
            Map<String, Object> out = new HashMap<>();
            out.put("type", "thinking");
            out.put("id", msgId);
            out.put("thinking", PathDisclosureSanitizer.sanitize(
                    thinkingBlock.getThinking() == null ? "" : thinkingBlock.getThinking()));
            out.put("createdAt", createdAt);
            if (durationMillis > 0) {
                // 向上取整保底 1s:同秒写入的消息(毫秒差)也显示「已思考 1s」而非无时长
                out.put("durationSeconds", Math.max(1, (int) Math.ceil(durationMillis / 1000.0)));
            }
            return out;
        }
        if (block instanceof ToolUseBlock toolUse) {
            Map<String, Object> out = new HashMap<>();
            out.put("type", "tool_call");
            out.put("id", toolUse.getId());
            out.put("name", toolUse.getName());
            out.put("input", serializeToolInput(toolUse));
            out.put("state", mapToolCallState(toolUse.getState()));
            out.put("createdAt", createdAt);
            return out;
        }
        if (block instanceof ToolResultBlock toolResult) {
            Map<String, Object> out = new HashMap<>();
            out.put("type", "tool_result");
            out.put("id", toolResult.getId());
            out.put("name", toolResult.getName());
            out.put("output", flattenToolResult(toolResult));
            // transcript 是历史快照：running 状态的 tool_result 只可能是异步
            // 后台化占位符（"Tool 'xxx' is running in background…"，真正进行中
            // 的调用不会持久化 result），任务早已完成——归一为 success，
            // 否则历史里已完成的 agent_send 永久显示 spinner（2026-09-12 实测 4 处）。
            String resultState = mapToolResultState(toolResult.getState());
            if ("running".equals(resultState)) {
                resultState = "success";
            }
            out.put("state", resultState);
            out.put("createdAt", createdAt);
            return out;
        }
        // data / hint / image / audio 等块不在转录同步范围内
        return null;
    }

    private String serializeToolInput(ToolUseBlock toolUse) {
        Map<String, Object> input = toolUse.getInput();
        if (input != null && !input.isEmpty()) {
            try {
                return PathDisclosureSanitizer.sanitize(objectMapper.writeValueAsString(input));
            } catch (Exception e) {
                log.debug("Failed to serialize tool input for {}", toolUse.getId(), e);
            }
        }
        String content = toolUse.getContent();
        return (content == null || content.isBlank()) ? "{}" : PathDisclosureSanitizer.sanitize(content);
    }

    private String flattenToolResult(ToolResultBlock toolResult) {
        if (toolResult.getOutput() == null || toolResult.getOutput().isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (ContentBlock block : toolResult.getOutput()) {
            if (block instanceof TextBlock textBlock && textBlock.getText() != null) {
                if (sb.length() > 0) {
                    sb.append("\n");
                }
                sb.append(textBlock.getText());
            }
        }
        return PathDisclosureSanitizer.sanitize(sb.toString());
    }

    private String mapToolCallState(ToolCallState state) {
        if (state == null) {
            return "pending";
        }
        return switch (state) {
            case PENDING -> "pending";
            case ASKING -> "asking";
            case ALLOWED -> "allowed";
            case SUBMITTED -> "submitted";
            case FINISHED -> "finished";
        };
    }

    private String mapToolResultState(ToolResultState state) {
        if (state == null) {
            return "success";
        }
        return switch (state) {
            case SUCCESS -> "success";
            case ERROR -> "error";
            case RUNNING -> "running";
            case INTERRUPTED -> "interrupted";
            case DENIED -> "denied";
        };
    }

    /** 统一为 ISO-8601（T 分隔 + UTC），保证前端 JS Date 可直接解析。 */
    private String normalizeTranscriptTimestamp(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return Instant.parse(value).toString();
        } catch (Exception ignored) {
            // fallthrough
        }
        try {
            String normalized = value.replace(' ', 'T');
            return LocalDateTime.parse(normalized).atZone(ZoneId.systemDefault()).toInstant().toString();
        } catch (Exception ignored) {
            return value;
        }
    }

    private Instant parseTimestamp(String value) {
        try {
            return Instant.parse(value);
        } catch (Exception ignored) {
        }
        try {
            String normalized = value.replace(' ', 'T');
            return LocalDateTime.parse(normalized).atZone(ZoneId.systemDefault()).toInstant();
        } catch (Exception ignored) {
            return null;
        }
    }
}
