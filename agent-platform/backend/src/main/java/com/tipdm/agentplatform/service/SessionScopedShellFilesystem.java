package com.tipdm.agentplatform.service;

import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.harness.agent.filesystem.local.LocalFilesystemWithShell;
import io.agentscope.harness.agent.filesystem.remote.store.NamespaceFactory;
import io.agentscope.harness.agent.workspace.LocalFsMode;
import io.agentscope.harness.agent.workspace.PathPolicy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 运行态文件系统（带 shell）：在框架 SESSION 命名空间之上再加一道「只认自己会话」的路径闸门。
 *
 * <p><b>为什么还需要这一层</b>：{@code IsolationScope.SESSION} 只约束<b>相对路径</b>
 * —— 框架把相对路径拼到 {@code runtimes/{agentId}/{sessionId}} 下，但<b>绝对路径</b>
 * 只要落在 {@code PathPolicy} 的根（{@code runtimes/{agentId}，整个 agent 的运行根}）
 * 之内就一律放行。后果是：任一用户的任务都能用绝对路径读写<b>别人会话</b>的
 * 产物与上传件（2026-10-09 实测：E 题任务读到了另一账号 D 题会话里的
 * {@code analysis_result.json}）。本类把可写根从「agent 根」收紧到
 * 「自己会话 + 自己的会话树（含子会话）+ 平台自有 {@code .harness}」。</p>
 *
 * <p><b>怎么判「自己」</b>：不查库、不依赖框架的 spawn registry，直接用磁盘证据 ——
 * 会话转录落在 {@code .harness/{userId}/agents/{agentName}/sessions/{sessionId}.jsonl}，
 * 而 {@code userId} 来自当次 {@link RuntimeContext}（JWT 里的登录用户）。同一账号的
 * 会话（全局那次与四问深挖各一条、历史会话）互相可见属同一信任域，跨账号一律不可见。
 * 由此还顺手避开了血缘查询的两个坑：查库的滞后（父编排刚派发就去读子会话产物时
 * spawn registry 可能还没落库）与失败时静默返回空表。</p>
 *
 * <p><b>拒绝的表现形态</b>：抛 {@link SecurityException}。框架侧
 * {@code LocalFilesystem.exists} 会捕获它并返回 false，于是 {@code OverlayFilesystem}
 * 转而问只读下层（定义区），最终对模型呈现为「该路径不存在」；其余文件操作
 * （ls / write / edit…）会把异常当作工具错误回给模型 —— 两者都是可接受的收口，
 * 且被拒的只会是「本来就不该访问的路径」。</p>
 *
 * <p><b>fail-open 的两个例外</b>（宁可少拦，也不能把正常流程卡死）：</p>
 * <ul>
 *   <li>{@code RuntimeContext} 缺失或没有 sessionId —— 非模型入口的内部调用，
 *       无法判定归属，按原行为放行；</li>
 *   <li>路径不在 {@code runtimes/{agentId}} 之内 —— 不归本层管
 *       （定义区由只读下层按自己的策略裁决）。</li>
 * </ul>
 */
public class SessionScopedShellFilesystem extends LocalFilesystemWithShell {

    private static final Logger log = LoggerFactory.getLogger(SessionScopedShellFilesystem.class);

    /** 平台自有的运行态子目录（物化的 skills、会话转录等），对模型只读可用。 */
    private static final String HARNESS_DIR = ".harness";

    /** harness 下按智能体分组的会话转录目录名。 */
    private static final String SESSIONS_DIR = "sessions";

    /** 会话目录名前缀：前端建的会话（main-）、子智能体会话（sub-）、匿名会话。 */
    private static final String MAIN_PREFIX = "main-";

    private static final String SUB_PREFIX = "sub-";

    private static final String ANONYMOUS_SESSION = "session-anonymous";

    /** glob 元字符：会话 id 里出现就按「不是自己的」处理（它来自 URL，不信任）。 */
    private static final String GLOB_META = "*?[]{\\";

    private final Path runtimeRoot;

    /**
     * 已确认属于本账号的会话 id。只缓存肯定结果：子会话随时会新出现，
     * 缓存否定结果会让「父编排读自己刚建出来的子会话产物」时好时坏。
     */
    private final Set<String> ownSessions = ConcurrentHashMap.newKeySet();

    public SessionScopedShellFilesystem(Path project,
                                        LocalFsMode mode,
                                        PathPolicy policy,
                                        int defaultTimeout,
                                        int maxOutputBytes,
                                        Map<String, String> env,
                                        boolean inheritEnv,
                                        NamespaceFactory namespaceFactory,
                                        Path shellCwd) {
        super(project, mode, policy, defaultTimeout, maxOutputBytes, env, inheritEnv, namespaceFactory, shellCwd);
        this.runtimeRoot = project.toAbsolutePath().normalize();
    }

    @Override
    protected Path resolvePath(RuntimeContext ctx, String path) {
        Path real = super.resolvePath(ctx, path);
        if (allowed(ctx, real)) {
            return real;
        }
        log.info("Session-scoped filesystem denied path={} session={}", path, ctx == null ? null : ctx.getSessionId());
        throw new SecurityException("路径不属于本会话，已拒绝：" + path
                + "（只能访问自己会话及其子会话的目录）");
    }

    /** 真实路径是否落在允许范围内。 */
    private boolean allowed(RuntimeContext ctx, Path real) {
        if (real == null) {
            return true;
        }
        Path normalized = real.toAbsolutePath().normalize();
        if (!normalized.startsWith(runtimeRoot)) {
            // 不归本层管：定义区（只读下层）与宿主其它路径由各自策略裁决
            return true;
        }
        Path rel = runtimeRoot.relativize(normalized);
        if (rel.getNameCount() == 0) {
            return true;
        }
        String first = rel.getName(0).toString();
        if (HARNESS_DIR.equals(first)) {
            return true;
        }
        if (!isSessionDirName(first)) {
            // 非会话目录（平台自己的文件）：维持原行为
            return true;
        }
        String sessionId = ctx == null ? null : ctx.getSessionId();
        if (sessionId == null || sessionId.isBlank()) {
            // 非模型入口的内部调用：判不了归属，不拦
            return true;
        }
        if (first.equals(sessionId) || ownSessions.contains(first)) {
            return true;
        }
        if (belongsToMe(ctx, first)) {
            ownSessions.add(first);
            return true;
        }
        return false;
    }

    private static boolean isSessionDirName(String name) {
        return name.startsWith(MAIN_PREFIX) || name.startsWith(SUB_PREFIX) || ANONYMOUS_SESSION.equals(name);
    }

    /**
     * 磁盘证据：该会话的转录在本账号的 harness 目录下。
     *
     * <p>只在自己账号的目录里找 —— 别的账号的会话天然落在别的 userId 目录下，
     * 因此跨账号读写在这里就被挡住；同一账号的会话（含子会话）放行。</p>
     */
    private boolean belongsToMe(RuntimeContext ctx, String sessionId) {
        String userId = ctx == null ? null : ctx.getUserId();
        if (userId == null || userId.isBlank() || unsafeSegment(userId) || unsafeSegment(sessionId)) {
            return false;
        }
        Path agents = runtimeRoot.resolve(HARNESS_DIR).resolve(userId).resolve("agents");
        if (!Files.isDirectory(agents)) {
            return false;
        }
        try (DirectoryStream<Path> agentDirs = Files.newDirectoryStream(agents)) {
            for (Path agentDir : agentDirs) {
                Path sessions = agentDir.resolve(SESSIONS_DIR);
                if (!Files.isDirectory(sessions)) {
                    continue;
                }
                try (DirectoryStream<Path> files =
                             Files.newDirectoryStream(sessions, sessionId + ".jsonl*")) {
                    if (files.iterator().hasNext()) {
                        return true;
                    }
                }
            }
        } catch (IOException e) {
            log.warn("Failed to probe harness transcripts for session {}: {}", sessionId, e.getMessage());
            return false;
        }
        return false;
    }

    /** 路径段是否含分隔符或 glob 元字符（用于目录名与通配匹配，必须拒绝）。 */
    private static boolean unsafeSegment(String segment) {
        if (segment == null || segment.isBlank() || segment.contains("/") || segment.contains("..")) {
            return true;
        }
        for (int i = 0; i < GLOB_META.length(); i++) {
            if (segment.indexOf(GLOB_META.charAt(i)) >= 0) {
                return true;
            }
        }
        return false;
    }
}
