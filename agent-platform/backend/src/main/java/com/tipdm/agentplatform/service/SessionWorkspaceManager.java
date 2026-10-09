package com.tipdm.agentplatform.service;

import com.tipdm.agentplatform.config.AgentScopeWakeupConfig;
import com.tipdm.agentplatform.web.error.ApiException;
import org.springframework.http.HttpStatus;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Stream;

/**
 * 运行态工作区管理器：会话产物目录（{@code runtimes/{agentId}/{sessionId}}）的
 * 创建、解析与回收，与开发态定义区（{@code agents/{agentId}/}）物理隔离。
 *
 * <p>布局目标：开发态定义区只承载 AGENTS.md / skills / subagents 等定义文件，
 * 模型运行产物一律落入运行态目录，由平台创建与清理，杜绝
 * 「开发者保存配置清空用户会话产物」与「会话目录跑偏仓库根」两类问题。</p>
 *
 * <p><strong>为什么是两层而不是三层（含 userId）：</strong>装配期
 * （{@code AgentAssemblyService}）只能拿到 agentId——AG-UI 注册是
 * {@code registerFactory(agentId, () -> assemble(config))}，闭包里没有 userId，
 * 而文件系统规格是装配期构造的：可写根只能到 agent 层，「按会话隔离」由框架按
 * {@code RuntimeContext.sessionId} 追加的命名空间实现。平台若另行创建三层目录，
 * 两套路径就会并存（三层空壳、两层才有产物）。</p>
 *
 * <p><strong>用户归属与隔离分别由谁负责：</strong>
 * <ul>
 *   <li>归属（知道是谁的）：逻辑层的 {@code agent_session_owner} 表记录
 *       (agent_id, session_id, user_id)，产物视图按此校验；
 *   <li>隔离（别人看不到）：装配期的 {@code IsolationScope.SESSION} 把模型视野
 *       收敛到自己的会话目录，与目录里有没有 userId 层无关。
 * </ul>
 * 目录只负责让「平台托管的目录」与「模型写入的目录」是同一个。</p>
 */
@Service
public class SessionWorkspaceManager {

    private static final Logger log = LoggerFactory.getLogger(SessionWorkspaceManager.class);

    /** 运行态根目录名（相对 workspace-root） */
    public static final String RUNTIMES_DIR = "runtimes";

    private final Path workspaceRoot;

    /**
     * 血缘查询（框架 spawn registry）：用于删除会话时联动清理其子智能体目录。
     * 允许为 {@code null}（单测与不需要血缘的场景）：此时只删本会话目录。
     */
    private final SessionLineageService lineageService;

    /** 无血缘依赖的构造器（单测 / 纯目录操作：只删本会话目录）。 */
    public SessionWorkspaceManager(@Value("${agent-platform.workspace-root}") String workspaceRoot) {
        this(workspaceRoot, null);
    }

    /** 生产构造器：注入血缘服务，删除会话时联动清理其子智能体目录。 */
    @Autowired
    public SessionWorkspaceManager(@Value("${agent-platform.workspace-root}") String workspaceRoot,
                                   SessionLineageService lineageService) {
        this.workspaceRoot = Paths.get(workspaceRoot).toAbsolutePath().normalize();
        this.lineageService = lineageService;
    }

    /**
     * runtimes/{agentId} —— 单个智能体的运行根，
     * 装配时作为文件工具（execute / read_file / write_file）的 project 根，
     * 与定义区（agents/{agentId}/）分离后，模型产物无法覆盖定义文件。
     *
     * <p>也是 execute 的 shell cwd：模型写相对路径即落在自己的会话目录
     * （{@link #resolveSessionDir}），与平台托管的目录是同一个。</p>
     */
    public Path resolveRuntimeRoot(String agentId) {
        if (agentId == null || agentId.isBlank()) {
            throw ApiException.badRequest("agentId 不能为空");
        }
        return safeResolve(workspaceRoot.resolve(RUNTIMES_DIR), agentId);
    }

    /**
     * runtimes/{agentId}/{sessionId} —— 会话产物目录（幂等创建）。
     *
     * <p>不带 userId 层：装配期拿不到 userId，平台托管的目录与模型写入的目录必须一致，
     * 用户归属改由 {@code agent_session_owner} 表承载，见类注释。</p>
     */
    public Path ensureSessionDir(String agentId, String sessionId) {
        Path dir = resolveSessionDir(agentId, sessionId);
        try {
            Files.createDirectories(dir);
        } catch (IOException e) {
            log.error("Failed to create session workspace: {}", dir, e);
            throw new ApiException(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL", "创建会话工作区失败: " + e.getMessage());
        }
        return dir;
    }

    /**
     * 解析会话产物目录（不创建）。
     */
    public Path resolveSessionDir(String agentId, String sessionId) {
        return safeResolve(resolveRuntimeRoot(agentId), sessionId);
    }

    /**
     * workspace-root 本身（供平台级共享总线等使用）。
     */
    public Path getWorkspaceRoot() {
        return workspaceRoot;
    }

    /**
     * runtimes/ 目录本身（供 GC 扫描时遍历）。
     */
    public Path getRuntimesRoot() {
        return workspaceRoot.resolve(RUNTIMES_DIR);
    }

    /**
     * 删除整个智能体的运行态根（runtimes/{agentId}，含其下全部用户会话产物），
     * 供删除智能体时联动清理；目录不存在时静默返回。
     */
    public void deleteRuntimeRoot(String agentId) {
        Path root = resolveRuntimeRoot(agentId);
        if (!Files.exists(root)) {
            return;
        }
        deleteRecursively(root);
        log.info("Deleted runtime root: {}", root);
    }

    /**
     * 删除会话产物目录（含其子智能体会话目录）。
     *
     * <p>按用户维度清理时由调用方结合 {@code agent_session_owner} 表
     * 先筛出该用户的 sessionId 列表，再逐个调用。</p>
     *
     * @param userId 会话归属用户：子会话血缘按 {@code userId:sessionId} 索引，缺失时跳过子目录联动清理
     */
    public void deleteSessionDir(String agentId, String userId, String sessionId) {
        // 共享总线上该会话的 inbox 队列（含未消费条目）联动清理，避免残留。
        deleteSessionInboxQueue(sessionId);
        Path harnessRoot = resolveRuntimeRoot(agentId).resolve(".harness");
        // harness 侧的会话转录（.harness/{userId}/agents/{agentName}/sessions/{sessionId}.jsonl）。
        //
        // 2026-10-09 修正：原实现假设 harness 根下按 sessionId 分层，去删 .harness/{sessionId}；
        // 而真实布局里 sessionId 在第四层，该路径恒不存在 —— Files.exists 静默为 false，
        // 转录从未被删。后果是 clearSession 只清了 Postgres 状态与产物目录，**完整对话转录
        // （含被污染的旧机器路径记忆）仍留在盘上**，模型再起会话时能从转录把记忆读回来
        // （2026-10-09 实测：main-3489e58b 清会话后，2.1 MB 转录仍在原地）。
        List<String> subSessions = List.of();
        if (lineageService != null && sessionId != null && !sessionId.isBlank()) {
            try {
                subSessions = lineageService.subSessionsOf(userId, sessionId);
            } catch (RuntimeException e) {
                log.warn("Failed to resolve subsessions for {}: {}", sessionId, e.getMessage());
            }
        }
        deleteHarnessTranscripts(harnessRoot, userId, sessionId, subSessions);
        // 旧布局兜底：历史上若确实存在 .harness/{sessionId} 目录，一并回收。
        Path harnessSession = safeResolve(harnessRoot, sessionId);
        if (Files.exists(harnessSession)) {
            deleteRecursively(harnessSession);
            log.info("Deleted session harness workspace: {}", harnessSession);
        }
        Path dir = resolveSessionDir(agentId, sessionId);
        if (Files.exists(dir)) {
            deleteRecursively(dir);
            log.info("Deleted session workspace: {}", dir);
        }
        // 删除父会话后不留孤儿：子智能体会话目录与父会话目录同级，靠框架 spawn registry 定位。
        deleteSubagentDirs(agentId, userId, sessionId);
    }

    /**
     * 删除 harness 侧某会话的转录文件。
     *
     * <p>真实布局：{@code runtimes/{agentId}/.harness/{userId}/agents/{agentName}/sessions/}
     * 下的 {@code {sessionId}.jsonl} 与 {@code {sessionId}.log.jsonl}（子智能体会话亦然，
     * sessionId 形如 {@code sub-xxxx}）。userId 缺失（半删状态）时回退为扫描 .harness 下
     * 所有用户目录，按 sessionId 精确匹配 —— sessionId 全局唯一，误删风险仅限同名文件。</p>
     *
     * <p>全程尽力而为：单个文件删除失败只告警，不中断会话删除流程。</p>
     */
    private void deleteHarnessTranscripts(Path harnessRoot, String userId, String sessionId,
                                          List<String> subSessionIds) {
        List<String> ids = new ArrayList<>();
        if (sessionId != null && !sessionId.isBlank()) {
            ids.add(sessionId);
        }
        if (subSessionIds != null) {
            for (String sub : subSessionIds) {
                if (sub != null && !sub.isBlank()) {
                    ids.add(sub);
                }
            }
        }
        if (ids.isEmpty() || !Files.isDirectory(harnessRoot)) {
            return;
        }
        List<Path> userDirs = new ArrayList<>();
        if (userId != null && !userId.isBlank()) {
            try {
                Path u = safeResolve(harnessRoot, userId);
                if (Files.isDirectory(u)) {
                    userDirs.add(u);
                }
            } catch (ApiException e) {
                log.warn("Skip illegal userId {} for harness cleanup: {}", userId, e.getMessage());
            }
        }
        if (userDirs.isEmpty()) {
            try (Stream<Path> entries = Files.list(harnessRoot)) {
                entries.filter(Files::isDirectory)
                        .filter(p -> !p.getFileName().toString().startsWith(".")) // 排除 .skills-cache
                        .forEach(userDirs::add);
            } catch (IOException e) {
                log.warn("Failed to list harness root {}: {}", harnessRoot, e.getMessage());
                return;
            }
        }
        for (Path userDir : userDirs) {
            Path agentsDir = userDir.resolve("agents");
            if (!Files.isDirectory(agentsDir)) {
                continue;
            }
            try (Stream<Path> agentDirs = Files.list(agentsDir)) {
                for (Path agentDir : agentDirs.filter(Files::isDirectory).toList()) {
                    Path sessions = agentDir.resolve("sessions");
                    if (!Files.isDirectory(sessions)) {
                        continue;
                    }
                    for (String id : ids) {
                        deleteIfExists(sessions.resolve(id + ".jsonl"));
                        deleteIfExists(sessions.resolve(id + ".log.jsonl"));
                    }
                }
            } catch (IOException e) {
                log.warn("Failed to clean harness transcripts under {}: {}", agentsDir, e.getMessage());
            }
        }
    }

    private void deleteIfExists(Path file) {
        try {
            if (Files.deleteIfExists(file)) {
                log.info("Deleted harness transcript: {}", file);
            }
        } catch (IOException e) {
            log.warn("Failed to delete harness transcript {}: {}", file, e.getMessage());
        }
    }

    private void deleteSubagentDirs(String agentId, String userId, String sessionId) {
        if (lineageService == null || sessionId == null || sessionId.isBlank()) {
            return;
        }
        // 子智能体会话目录与父会话目录同级（runtimes/{agentId}/sub-*），目录名不携带父会话 ID。
        // 归属关系取自框架记录在父会话状态里的 spawn registry（SessionLineageService），
        // 因此这里不需要扫描任何文件内容。
        for (String subSessionId : lineageService.subSessionsOf(userId, sessionId)) {
            Path dir;
            try {
                // 子会话 id 取自框架 spawn registry，属内部数据；但它仍是「外部写入的字符串」，
                // 不能直接 resolve —— 一条脏数据（含 .. 或 /）就会越出 runtimes/{agentId}。
                // 清理路径上遇到脏数据只跳过并告警，不中断其余子目录的回收。
                dir = safeResolve(resolveRuntimeRoot(agentId), subSessionId);
            } catch (ApiException e) {
                log.warn("Skip illegal subagent session id {} for parent {}: {}",
                        subSessionId, sessionId, e.getMessage());
                continue;
            }
            if (Files.isDirectory(dir)) {
                deleteRecursively(dir);
                log.info("Deleted subagent workspace for session {}: {}", sessionId, dir);
            }
        }
    }

    /**
     * 删除某会话在共享总线上遗留的 inbox 队列：{workspaceRoot}/.agentscope/bus/queues/agentscope_inbox_&lt;sessionId&gt;_*。
     *
     * <p>inbox 目录随每次 run 创建、drain 后条目删除但目录保留；会话清理/删除若不同步
     * 清理，会留下未消费条目与空目录。这里按前缀匹配删除，目录不存在时静默返回。</p>
     */
    public void deleteSessionInboxQueue(String sessionId) {
        if (sessionId == null || sessionId.isBlank()) {
            return;
        }
        Path queues = workspaceRoot.resolve(AgentScopeWakeupConfig.SHARED_BUS_ROOT).resolve("queues");
        if (!Files.isDirectory(queues)) {
            return;
        }
        String prefix = "agentscope_inbox_" + sessionId + "_";
        try (Stream<Path> entries = Files.list(queues)) {
            for (Path dir : entries.filter(Files::isDirectory)
                    .filter(p -> p.getFileName().toString().startsWith(prefix))
                    .toList()) {
                deleteRecursively(dir);
                log.info("Deleted session inbox queue: {}", dir);
            }
        } catch (IOException e) {
            log.warn("Failed to clean session inbox queues for {}: {}", sessionId, e.getMessage());
        }
    }

    /**
     * 归一化解析 Agent 定义区：workspacePath 为相对路径（agents/{id}）或绝对路径均可，
     * 统一基于 workspace-root 解析并做前缀校验（防路径穿越）。
     * 注意：此处是整个路径的解析（可含多级目录），与 {@link #safeResolve} 的单段限制不同。
     */
    public Path resolveAgentDefinitionDir(String workspacePath) {
        String resolved = workspacePath == null || workspacePath.isBlank()
                ? Paths.get("agents").resolve("_default").toString()
                : workspacePath;
        Path path = workspaceRoot.resolve(resolved).normalize();
        if (!path.startsWith(workspaceRoot)) {
            throw ApiException.badRequest("非法工作区路径: " + workspacePath);
        }
        return path;
    }

    private Path safeResolve(Path base, String segment) {
        String safe = sanitizeSegment(segment);
        Path path = base.resolve(safe).normalize();
        if (!path.startsWith(base)) {
            throw ApiException.badRequest("非法路径段: " + segment);
        }
        return path;
    }

    /**
     * 路径段清洗：拒绝空段、绝对路径与「..」穿越，仅保留普通目录名。
     */
    private String sanitizeSegment(String segment) {
        if (segment == null || segment.isBlank()) {
            throw ApiException.badRequest("路径段不能为空");
        }
        String trimmed = segment.trim().replace('\\', '/');
        if (trimmed.startsWith("/") || trimmed.contains("..")
                || trimmed.contains("/") || trimmed.isBlank()) {
            throw ApiException.badRequest("非法路径段: " + segment);
        }
        return trimmed;
    }

    private void deleteRecursively(Path dir) {
        try (Stream<Path> walk = Files.walk(dir)) {
            for (Path p : walk.sorted(Comparator.reverseOrder()).toList()) {
                Files.deleteIfExists(p);
            }
        } catch (IOException e) {
            log.warn("Failed to delete directory {} (残留不影响运行): {}", dir, e.getMessage());
        }
    }
}
