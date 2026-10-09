package com.tipdm.agentplatform.web;

import com.tipdm.agentplatform.domain.AgentStatus;
import com.tipdm.agentplatform.service.AgentConfigService;
import com.tipdm.agentplatform.service.AgentRuntimeService;
import com.tipdm.agentplatform.service.PendingFormInterruptStore;
import com.tipdm.agentplatform.web.auth.JwtInterceptor;
import com.tipdm.agentplatform.web.auth.RequirePermission;
import com.tipdm.agentplatform.web.dto.AgentDtos.AgentConfigRequest;
import com.tipdm.agentplatform.web.dto.AgentDtos.AgentConfigResponse;
import com.tipdm.agentplatform.web.dto.AgentDtos.AssembleResponse;
import com.tipdm.agentplatform.web.dto.CommonDtos.PageResponse;
import com.tipdm.agentplatform.web.dto.RuntimeDtos.SessionInfo;
import com.tipdm.agentplatform.web.dto.RuntimeDtos.SessionTranscriptResponse;
import com.tipdm.agentplatform.web.error.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/**
 * Agent 管理控制器（Management 层）：保留业务配置管理与会话运维接口。
 *
 * <p>本控制器不处理任何运行时交互（SSE 流式对话、HITL 恢复、表单提交等），
 * 这些运行时功能已迁移至 AG-UI 标准协议，通过框架自动暴露的
 * POST /agui/run/{agentId} 端点提供。</p>
 *
 * <p>保留接口：</p>
 * <ul>
 *   <li>CRUD: GET /, GET /{id}, POST /, PUT /{id}, DELETE /{id}</li>
 *   <li>状态变更: PATCH /{id}/status</li>
 *   <li>装配触发: POST /{id}/assemble</li>
 *   <li>会话运维: GET /{id}/sessions, POST /{id}/sessions/{sessionId}/clear,
 *       POST /{id}/sessions/{sessionId}/interrupt（只中断在跑的 run）</li>
 * </ul>
 *
 * <p>废弃接口（已迁移至 AG-UI）：</p>
 * <ul>
 *   <li>POST /{id}/chat → POST /agui/run/{id}</li>
 *   <li>POST /{id}/chat/stream → POST /agui/run/{id}</li>
 *   <li>POST /{id}/hitl/resume → AG-UI SubmitToolOutputs 机制</li>
 *   <li>POST /{id}/form/answer → 同上</li>
 *   <li>POST /{id}/hitl/form/answer → 同上</li>
 *   <li>POST /{id}/plan/approve → 发送普通用户消息</li>
 *   <li>POST /{id}/welcome-form/answer → 前端在 messages 中拼接合成消息</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/agents")
public class AgentManagementController {

    private final AgentConfigService service;
    private final AgentRuntimeService runtimeService;
    private final PendingFormInterruptStore pendingFormStore;
    private final com.tipdm.agentplatform.service.SessionProgressService progressService;
    private final com.tipdm.agentplatform.harness.WakeupInterruptRegistrar wakeupInterruptRegistrar;
    private final SessionAccessGuard accessGuard;

    public AgentManagementController(AgentConfigService service,
                                     AgentRuntimeService runtimeService,
                                     PendingFormInterruptStore pendingFormStore,
                                     com.tipdm.agentplatform.service.SessionProgressService progressService,
                                     com.tipdm.agentplatform.harness.WakeupInterruptRegistrar wakeupInterruptRegistrar,
                                     SessionAccessGuard accessGuard) {
        this.service = service;
        this.runtimeService = runtimeService;
        this.pendingFormStore = pendingFormStore;
        this.progressService = progressService;
        this.wakeupInterruptRegistrar = wakeupInterruptRegistrar;
        this.accessGuard = accessGuard;
    }

    /**
     * 智能体列表。
     *
     * <p>刻意<b>不加</b>管理端权限码：同一接口是「智能体广场」的数据源
     * （{@code /space} 首页、任务页、对话页与侧边栏会话树都由普通登录用户拉取），
     * 加码会直接让这些页面 403。改为对非管理员脱敏——只摘掉 systemPrompt
     * （编排契约 + 提示词），管理端编辑页凭 {@code agent:menu} 拿完整字段。</p>
     */
    @GetMapping
    public PageResponse<AgentConfigResponse> list(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) UUID tag,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            HttpServletRequest request) {
        PageResponse<AgentConfigResponse> result = service.list(search, tag, page, size);
        if (accessGuard.isAdmin(request)) {
            return result;
        }
        return new PageResponse<>(
                result.content().stream()
                        .map(com.tipdm.agentplatform.web.dto.AgentDtos.AgentConfigResponse::redacted)
                        .toList(),
                result.page(), result.size(), result.totalElements(), result.totalPages());
    }

    /**
     * 智能体详情（含 systemPrompt / welcomeForm 等完整配置）。
     *
     * <p>消费方只有管理端编辑页（{@code /admin/agents/:id}，路由守卫 {@code agent:menu}），
     * 故按同一权限码收敛；广场侧用列表接口即可。</p>
     */
    @GetMapping("/{id}")
    @RequirePermission("agent:menu")
    public AgentConfigResponse get(@PathVariable UUID id) {
        return service.get(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @RequirePermission("agent:create")
    public AgentConfigResponse create(@Valid @RequestBody AgentConfigRequest request) {
        return service.create(request);
    }

    @PutMapping("/{id}")
    @RequirePermission("agent:update")
    public AgentConfigResponse update(@PathVariable UUID id, @Valid @RequestBody AgentConfigRequest request) {
        return service.update(id, request);
    }

    @PatchMapping("/{id}/status")
    @RequirePermission("agent:update")
    public AgentConfigResponse updateStatus(@PathVariable UUID id, @RequestBody StatusBody body) {
        return service.updateStatus(id, body.status());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @RequirePermission("agent:delete")
    public void delete(@PathVariable UUID id) {
        service.delete(id);
    }

    /**
     * 触发装配（重建工作区定义文件 + 构建 HarnessAgent 实例）。
     *
     * <p>原实现无任何鉴权，同文件 create/update/delete 都有权限码——任意登录用户
     * 可反复触发装配（写盘、重建 workspace、全量文件复制）。补 {@code agent:update}
     * 与"修改智能体"同权（该方法即装配缓存失效后的重建，属配置副作用）。</p>
     */
    @PostMapping("/{id}/assemble")
    @RequirePermission("agent:update")
    public AssembleResponse assemble(@PathVariable UUID id) {
        return service.assemble(id);
    }

    @GetMapping("/{id}/sessions")
    public List<SessionInfo> sessions(@PathVariable UUID id,
                                      @RequestParam(defaultValue = "false") boolean includeArchived,
                                      HttpServletRequest request) {
        var config = service.requireConfigEntity(id);
        // 会话按真实用户分区：当前登录用户（只认 JWT），不允许匿名
        return runtimeService.listSessions(config, requireUserId(request), includeArchived);
    }

    public record TitleBody(String title) { }

    @PatchMapping("/{id}/sessions/{sessionId}/title")
    public void title(@PathVariable UUID id, @PathVariable String sessionId,
                      @RequestBody TitleBody body, HttpServletRequest request) {
        runtimeService.setTitle(service.requireConfigEntity(id), requireUserId(request), sessionId, body.title());
    }

    /**
     * 会话转录：返回后端持久化的消息上下文，供前端同步「子智能体完成 → 后端唤醒续跑」
     * 这类非 AG-UI 推送路径产生的新段落（AG-UI SSE 只推送前端自己发起的 run）。
     */
    @GetMapping("/{id}/sessions/{sessionId}/transcript")
    public SessionTranscriptResponse transcript(
            @PathVariable UUID id,
            @PathVariable String sessionId,
            HttpServletRequest request) {
        var config = service.requireConfigEntity(id);
        return runtimeService.transcript(config, requireUserId(request), sessionId);
    }

    /**
     * 会话进度台账（L3）：停滞看护周期性写入的结构化进度快照，供前端/脚本渲染
     * 超长任务进度与「疑似停滞」徽标（nextAction + stallNow）。
     */
    @GetMapping("/{id}/sessions/{sessionId}/progress")
    public com.tipdm.agentplatform.web.dto.RuntimeDtos.SessionProgressResponse progress(
            @PathVariable UUID id,
            @PathVariable String sessionId,
            HttpServletRequest request) {
        service.requireConfigEntity(id);
        String userId = requireUserId(request);
        // 越权防护：进度台账按 (agentId, sessionId) 查询且响应含 lastText（会话尾文本），
        // 原先解析出 userId 却丢弃未用，改 sessionId 即可读他人会话内容。
        accessGuard.requireSessionOwned(id, userId, sessionId, request);
        return progressService.sessionProgress(id.toString(), sessionId);
    }

    // ---------- M11: 未提交表单中断登记（前端刷新后 resume 续填） ----------
    // ui_form_advanced 挂起后，AG-UI 把 pending interrupt（id = {replyId}:{toolCallId}）
    // 存在进程内存，replyId 不出现在 transcript / state store——前端刷新即丢，无法 resume。
    // 前端收到 RUN_FINISHED(interrupt) 时把 interruptId 上报到这里；刷新/回访后查回，
    // 用标准 AG-UI resume 续填。后端重启后框架 pending 与登记表一并清空，
    // 前端 resume 降级为 user-message 新 run，语义自洽（见 PendingFormInterruptStore 注释）。

    /** 前端上报该会话的一条 pending form interrupt（按 toolCallId 覆盖）。 */
    @PutMapping("/{id}/sessions/{sessionId}/form-interrupts")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void putFormInterrupt(
            @PathVariable UUID id,
            @PathVariable String sessionId,
            @RequestBody FormInterruptBody body,
            HttpServletRequest request) {
        service.requireConfigEntity(id);
        if (body.interruptId() == null || body.toolCallId() == null
                || body.interruptId().isBlank() || body.toolCallId().isBlank()) {
            throw ApiException.badRequest("interruptId 与 toolCallId 必填");
        }
        pendingFormStore.put(id.toString(), requireUserId(request), sessionId,
                new PendingFormInterruptStore.PendingFormInterrupt(
                        body.interruptId(), body.replyId(), body.toolCallId(),
                        body.toolName(), body.toolInput(), body.createdAt(), body.runId()));
    }

    /** 列出该会话全部待续填表单中断（无则空数组）。返回前与框架 pending 集合对账，剔除已被消费的陈旧条目。 */
    @GetMapping("/{id}/sessions/{sessionId}/form-interrupts")
    public List<PendingFormInterruptStore.PendingFormInterrupt> listFormInterrupts(
            @PathVariable UUID id,
            @PathVariable String sessionId,
            HttpServletRequest request) {
        service.requireConfigEntity(id);
        return wakeupInterruptRegistrar.filterLive(
                sessionId, pendingFormStore.list(id.toString(), requireUserId(request), sessionId));
    }

    /** run 正常收尾后清空该会话登记。 */
    @DeleteMapping("/{id}/sessions/{sessionId}/form-interrupts")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void clearFormInterrupts(
            @PathVariable UUID id,
            @PathVariable String sessionId,
            HttpServletRequest request) {
        service.requireConfigEntity(id);
        pendingFormStore.clear(id.toString(), requireUserId(request), sessionId);
    }

    public record FormInterruptBody(String interruptId, String replyId, String toolCallId,
                                    String toolName, String toolInput, String createdAt, String runId) {
    }

    /**
     * 归档 / 取消归档会话（幂等）。
     *
     * <p>只把会话从默认列表隐藏，状态与产物目录都保留，取消归档后完全恢复；
     * 不可逆清除走 {@code POST /{id}/sessions/{sessionId}/clear}。</p>
     */
    @PatchMapping("/{id}/sessions/{sessionId}/archive")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void archiveSession(@PathVariable UUID id,
                               @PathVariable String sessionId,
                               @RequestBody ArchiveBody body,
                               HttpServletRequest request) {
        var config = service.requireConfigEntity(id);
        String userId = requireUserId(request);
        // 越权防护：归档状态归属表按 (agentId, sessionId) 定位，不带 userId，
        // 不校验归属的话任何人拿到 sessionId 就能改他人会话的归档状态。
        accessGuard.requireSessionOwned(id, userId, sessionId, request);
        runtimeService.setArchived(config, userId, sessionId, body.archived());
    }

    public record ArchiveBody(boolean archived) {
    }

    @PostMapping("/{id}/sessions/{sessionId}/clear")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void clearSession(@PathVariable UUID id, @PathVariable String sessionId, HttpServletRequest request) {
        var config = service.requireConfigEntity(id);
        String userId = requireUserId(request);
        // 越权防护：这是不可逆删除（产物目录 + 归属行 + 状态行）。下游 deleteSession /
        // deleteSessionDir 均按 (agentId, sessionId) 定位、不带 userId，不校验归属的话
        // 任何人拿到 sessionId 即可删除他人会话的全部产物。
        accessGuard.requireSessionOwned(id, userId, sessionId, request);
        runtimeService.clearSession(config, userId, sessionId);
    }

    /**
     * 中断会话正在跑的 run（幂等；会话空闲时是静默 no-op）。
     *
     * <p>只停 run，不删任何数据 —— 与 {@code clear}（不可逆删除）刻意分开：
     * 站点工作台的「暂停任务」要的是前者。响应体返回是否确实发出了中断。</p>
     */
    @PostMapping("/{id}/sessions/{sessionId}/interrupt")
    public InterruptResult interruptSession(@PathVariable UUID id, @PathVariable String sessionId,
                                            HttpServletRequest request) {
        var config = service.requireConfigEntity(id);
        String userId = requireUserId(request);
        // 中断会改变他人会话的运行态（在跑的 run 被叫停），必须校验归属
        accessGuard.requireSessionOwned(id, userId, sessionId, request);
        return new InterruptResult(runtimeService.interruptSession(config, userId, sessionId));
    }

    /** @param stopped 是否确实对在跑的 run 发出了中断（false = 原本就空闲） */
    public record InterruptResult(boolean stopped) {
    }

    /**
     * 解卡会话：清除遗留 ASKING/interrupt 状态，但保留会话 ID、归属记录和产物目录。
     */
    @PostMapping("/{id}/sessions/{sessionId}/recover")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void recoverSession(@PathVariable UUID id, @PathVariable String sessionId,
                               HttpServletRequest request) {
        var config = service.requireConfigEntity(id);
        String userId = requireUserId(request);
        // 解卡会清除会话运行态，等同他人会话的写操作，同样需要归属校验
        accessGuard.requireSessionOwned(id, userId, sessionId, request);
        runtimeService.recoverSession(config, userId, sessionId);
    }

    /** 全局过滤器已强制登录；此处仅作防御性兜底，避免匿名会话分区被创建/访问。 */
    private static String requireUserId(HttpServletRequest request) {
        String userId = JwtInterceptor.resolveUserId(request);
        if (userId == null || userId.isBlank()) {
            throw com.tipdm.agentplatform.web.error.ApiException.unauthorized("未登录或登录已过期，请重新登录");
        }
        return userId;
    }

    private void requireActive(com.tipdm.agentplatform.domain.AgentConfig config) {
        if (config.getStatus() != AgentStatus.active) {
            throw ApiException.badRequest("Agent 未启用，请先激活");
        }
    }

    public record StatusBody(AgentStatus status) {
    }
}
