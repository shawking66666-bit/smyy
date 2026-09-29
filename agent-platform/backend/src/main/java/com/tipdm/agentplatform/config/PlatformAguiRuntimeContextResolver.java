package com.tipdm.agentplatform.config;

import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.agui.runtime.AguiRuntimeContextRequest;
import io.agentscope.core.agui.runtime.AguiRuntimeContextResolver;
import com.tipdm.agentplatform.harness.SessionAgentRegistry;
import com.tipdm.agentplatform.harness.SessionPermissionReconciler;
import com.tipdm.agentplatform.service.AgentAssemblyService;
import com.tipdm.agentplatform.service.JwtService;
import com.tipdm.agentplatform.service.RunModelSelection;
import com.tipdm.agentplatform.service.SessionKnowledgeRef;
import com.tipdm.agentplatform.service.SessionKnowledgeService;
import com.tipdm.agentplatform.service.SessionOwnerService;
import com.tipdm.agentplatform.service.SessionWorkspaceManager;
import com.tipdm.agentplatform.service.credential.ModelCredentialService;
import com.tipdm.agentplatform.web.auth.JwtInterceptor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.UUID;

/**
 * AG-UI 运行时上下文解析器：把请求级登录用户（只认 JWT payload，无身份头兜底）
 * 写入 RuntimeContext，替换框架默认的共享命名空间，实现终端用户级会话隔离；
 * 并在 run 前置幂等创建该用户的会话产物目录（runtimes/{agentId}/{sessionId}），
 * 使 AG-UI 入口与平台自有 chat 入口的目录托管行为一致；同时记录会话归属到
 * agent_session_owner 表（两层目录不含 userId，归属靠表承载）。
 *
 * <p>不允许匿名使用：请求未携带有效登录身份时抛出 401（全局 {@code JwtAuthFilter}
 * 已对 /agui/** 强制登录，这里作为第二道防线）。
 *
 * <p>注册为 Bean 后由 agentscope-agui-spring-boot-starter 的
 * {@code ObjectProvider<AguiRuntimeContextResolver>.getIfAvailable()} 自动采用。</p>
 */
@Component
public class PlatformAguiRuntimeContextResolver implements AguiRuntimeContextResolver {

    private static final Logger log = LoggerFactory.getLogger(PlatformAguiRuntimeContextResolver.class);

    private final JwtService jwtService;
    private final SessionWorkspaceManager sessionWorkspaceManager;
    private final SessionOwnerService sessionOwnerService;
    private final SessionAgentRegistry sessionAgentRegistry;
    private final AgentAssemblyService assemblyService;
    private final SessionPermissionReconciler permissionReconciler;
    private final SessionKnowledgeService sessionKnowledgeService;
    private final com.tipdm.agentplatform.harness.RunLeaseStore runLeaseStore;
    private final com.tipdm.agentplatform.harness.SessionActivityTracker activityTracker;
    private final ModelCredentialService modelCredentialService;

    public PlatformAguiRuntimeContextResolver(JwtService jwtService,
                                              SessionWorkspaceManager sessionWorkspaceManager,
                                              SessionOwnerService sessionOwnerService,
                                              SessionAgentRegistry sessionAgentRegistry,
                                              AgentAssemblyService assemblyService,
                                              SessionPermissionReconciler permissionReconciler,
                                              SessionKnowledgeService sessionKnowledgeService,
                                              com.tipdm.agentplatform.harness.RunLeaseStore runLeaseStore,
                                              com.tipdm.agentplatform.harness.SessionActivityTracker activityTracker,
                                              ModelCredentialService modelCredentialService) {
        this.jwtService = jwtService;
        this.sessionWorkspaceManager = sessionWorkspaceManager;
        this.sessionOwnerService = sessionOwnerService;
        this.sessionAgentRegistry = sessionAgentRegistry;
        this.assemblyService = assemblyService;
        this.permissionReconciler = permissionReconciler;
        this.sessionKnowledgeService = sessionKnowledgeService;
        this.runLeaseStore = runLeaseStore;
        this.activityTracker = activityTracker;
        this.modelCredentialService = modelCredentialService;
    }

    @Override
    public RuntimeContext resolve(AguiRuntimeContextRequest<?> request) {
        // 1. 解析登录用户：只认 Authorization: Bearer JWT（不允许匿名）
        String userId = resolveUserId(request);

        // 1.5 对话模型选择（forwardedProps.credential_id + model）：校验凭证可用性
        //（本人或平台共享）并解密，放入 ThreadLocal 供注册表工厂装配时覆盖模型。
        // resolve() 每 run 必经且无条件 set/clear，ThreadLocal 值不会跨 run 泄漏。
        applyRunModelSelection(request, userId);

        // 2. 会话 ID：AG-UI 的 threadId 即平台 sessionId（前端 main-{uuid}）
        String threadId = request.getInput() == null ? null : request.getInput().getThreadId();
        String sessionId = threadId == null || threadId.isBlank()
                ? "session-anonymous" : threadId;

        // run 互斥守卫（可靠性收口 2026-09-15）：同一会话同时只允许一个活跃 run。
        // 并发 run 会互踩框架会话状态（agent_state CAS、HITL pending interrupt），
        // 此前静默放行正是「补发消息唤醒不可行」结论的根因。已有 run 在跑时拒绝
        // 新 run（409）；LLM 流停滞的僵尸 run 由 RunSilenceDetector 判死并
        // forceEnd 释放计数后自然放行。
        if (sessionId != null && !sessionId.isBlank() && activityTracker.isRunning(sessionId)) {
            log.warn("Concurrent run rejected: session {} already has an active run", sessionId);
            throw com.tipdm.agentplatform.web.error.ApiException.conflict(
                    "该会话有正在执行的任务，请等待其完成后再试");
        }

        // 3. 运行前托管会话产物目录（幂等创建）
        String agentId = request.getPathAgentId();
        if (agentId == null || agentId.isBlank()) {
            agentId = request.getHeaderAgentId();
        }
        if (agentId != null && !agentId.isBlank()) {
            try {
                sessionWorkspaceManager.ensureSessionDir(agentId, sessionId);
                sessionOwnerService.record(agentId, sessionId, userId);
                // run 级 checkpoint（可靠性收口 2026-09-14）：登记在途租约，
                // 进程死亡后由 RunLeaseReconciler 识别孤儿 run 并驱动恢复。
                runLeaseStore.upsert(userId, sessionId, agentId);
            } catch (RuntimeException e) {
                log.warn("AG-UI session workspace ensure failed (agent={}): {}", agentId, e.getMessage());
            }
        }

        if (agentId != null && !agentId.isBlank()) {
            sessionAgentRegistry.register(agentId, sessionId);
            // 会话的权限上下文是持久化的、只在新会话播种：平台后加的 ALLOW 规则（如
            // todo_write）对既有会话不生效，会让工具落回框架默认 ASK 并卡死会话。
            // 每次 run 前按策略对账补齐（幂等，无缺失不写库）。
            UUID agentUuid = parseAgentId(agentId);
            var assembled = agentUuid == null ? null : assemblyService.requireAssembledById(agentId);
            if (assembled != null) {
                permissionReconciler.reconcile(
                        agentUuid, assembled.getStateStore(), userId, sessionId);
            }
        }
        RuntimeContext.Builder ctx = RuntimeContext.builder()
                .userId(userId)
                .sessionId(sessionId);
        // 让异步工具（AsyncToolMiddleware）的 wakeup payload 携带所属智能体：
        // 框架在 enqueueWakeup 时读取 ctx.get("agentId")，缺失时 payload 的 agentId 为空，
        // 跨重启回填 session→agent 注册表会丢失该会话的归属信息。
        if (agentId != null && !agentId.isBlank()) {
            ctx.put("agentId", agentId);
        }
        // 会话级知识库关联：工具（KnowledgeSearchTool）与中间件
        // （SessionKnowledgeContextMiddleware）在调用期按类型取回。
        // 无 agentId / 匿名会话时注入空快照，保证工具行为一致。
        if (agentId != null && !agentId.isBlank() && sessionId != null && !sessionId.isBlank()) {
            ctx.put(SessionKnowledgeRef.class,
                    new SessionKnowledgeRef(
                            sessionKnowledgeService.getKnowledgeBaseIds(agentId, sessionId)));
        } else {
            ctx.put(SessionKnowledgeRef.class, SessionKnowledgeRef.NONE);
        }
        return ctx.build();
    }

    /** 平台智能体 ID 即 config UUID；非 UUID（历史值）时返回 null。 */
    private static UUID parseAgentId(String agentId) {
        try {
            return UUID.fromString(agentId);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /**
     * 对话页「选择模型」：run 请求 forwardedProps 携带 {@code credential_id + model}
     * （自定义模型名也走此通道）。未携带时清除残留（回落智能体默认模型）；
     * 携带但凭证不可用/缺 Key 时直接 400，避免带病 run。
     */
    private void applyRunModelSelection(AguiRuntimeContextRequest<?> request, String userId) {
        try {
            var input = request.getInput();
            Object credentialId = input == null ? null : input.getForwardedProp("credential_id");
            Object model = input == null ? null : input.getForwardedProp("model");
            if (credentialId == null || model == null
                    || credentialId.toString().isBlank() || model.toString().isBlank()) {
                RunModelSelection.clear();
                return;
            }
            var data = modelCredentialService.resolveDecrypted(userId, credentialId.toString().trim());
            String apiKey = data.get("api_key") == null ? null : data.get("api_key").toString();
            String provider = data.get("type") == null ? null : data.get("type").toString();
            if (provider == null || provider.isBlank()) {
                throw com.tipdm.agentplatform.web.error.ApiException.badRequest(
                        "所选模型凭证缺少供应商标识");
            }
            if (apiKey == null || apiKey.isBlank()) {
                throw com.tipdm.agentplatform.web.error.ApiException.badRequest(
                        "所选模型凭证未配置 API Key");
            }
            String baseUrl = data.get("base_url") == null ? null : data.get("base_url").toString();
            String modelName = model.toString().trim();
            // cacheKey 必须含 provider：凭证 type 被修正（如 dashscope→openai）后协议跟着变，
            // 若 key 不含 provider，装配缓存会命中旧的错协议实例（404 复现）。
            RunModelSelection.set(new RunModelSelection(
                    provider,
                    modelName,
                    apiKey,
                    baseUrl == null || baseUrl.isBlank() ? null : baseUrl.trim(),
                    credentialId + "|" + provider + "|" + modelName + "|" + Integer.toHexString(apiKey.hashCode())));
        } catch (RuntimeException e) {
            // 失败路径同样不能把 ThreadLocal 留给同线程的下一个 run
            RunModelSelection.clear();
            throw e;
        }
    }

    private String resolveUserId(AguiRuntimeContextRequest request) {
        // 1. Authorization: Bearer JWT（权威来源）
        String auth = request.firstHeader(JwtInterceptor.AUTHORIZATION_HEADER);
        if (auth != null && !auth.isBlank()) {
            String[] parts = auth.trim().split("\\s+", 2);
            if (parts.length == 2 && "bearer".equalsIgnoreCase(parts[0])) {
                var payload = jwtService.decode(parts[1].trim()).orElse(null);
                if (payload != null && payload.userId() != null && !payload.userId().isBlank()) {
                    return payload.userId();
                }
            }
        }
        // 2. 不允许匿名访问：无 token / token 无效 / token 缺 userId → 401
        //    原先此处还有 X-User-ID 头兜底，已随「身份只认 JWT」一并移除：
        //    该兜底属 fail-open，一旦 JwtAuthFilter 的 urlPatterns 调整即可被用来伪造身份。
        throw com.tipdm.agentplatform.web.error.ApiException.unauthorized("未登录或登录已过期，请重新登录");
    }
}
