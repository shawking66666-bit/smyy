package com.tipdm.agentplatform.service;

import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.UserMessage;
import io.agentscope.core.permission.PermissionBehavior;
import io.agentscope.core.permission.PermissionContextState;
import io.agentscope.core.permission.PermissionMode;
import io.agentscope.core.permission.PermissionRule;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.ToolParam;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.extensions.postgresql.state.PostgresAgentStateStore;
import io.agentscope.core.model.ExecutionConfig;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ModelCreationContext;
import io.agentscope.core.model.ModelRegistry;
import io.agentscope.harness.agent.bus.MessageBus;
import com.tipdm.agentplatform.harness.AttachmentInlineGuardMiddleware;
import com.tipdm.agentplatform.harness.ExpandedAttachmentTruncationMiddleware;
import com.tipdm.agentplatform.harness.HitlRecoveryGuardMiddleware;
import com.tipdm.agentplatform.harness.SessionActivityMiddleware;
import com.tipdm.agentplatform.harness.SessionActivityTracker;
import com.tipdm.agentplatform.harness.SessionKnowledgeContextMiddleware;
import com.tipdm.agentplatform.harness.SubagentRecoveryGuardMiddleware;
import com.tipdm.agentplatform.harness.VersionSafePostgresAgentStateStore;
import com.tipdm.agentplatform.config.FileSystemAgentLoader;
import com.tipdm.agentplatform.repository.AgentConfigRepository;
import io.agentscope.harness.agent.HarnessAgent;
import io.agentscope.harness.agent.IsolationScope;
import io.agentscope.harness.agent.filesystem.AbstractFilesystem;
import io.agentscope.harness.agent.filesystem.model.ExecuteResponse;
import io.agentscope.harness.agent.filesystem.sandbox.AbstractSandboxFilesystem;
import io.agentscope.harness.agent.memory.compaction.CompactionConfig;
import io.agentscope.harness.agent.memory.compaction.ToolResultEvictionConfig;
import io.agentscope.harness.agent.filesystem.OverlayFilesystem;
import io.agentscope.harness.agent.filesystem.local.LocalFilesystem;
import io.agentscope.harness.agent.filesystem.local.LocalFilesystemWithShell;
import io.agentscope.harness.agent.filesystem.remote.store.NamespaceFactory;
import io.agentscope.harness.agent.filesystem.spec.LocalFilesystemSpec;
import io.agentscope.harness.agent.skill.curator.SkillCuratorConfig;
import io.agentscope.harness.agent.subagent.SubagentDeclaration;
import io.agentscope.harness.agent.subagent.WorkspaceMode;
import io.agentscope.harness.agent.workspace.LocalFsMode;
import io.agentscope.harness.agent.workspace.PathPolicy;
import com.tipdm.agentplatform.domain.AgentConfig;
import com.tipdm.agentplatform.domain.Subagent;
import com.tipdm.agentplatform.domain.Skill;
import com.fasterxml.jackson.databind.JsonNode;

import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.URI;

import com.tipdm.agentplatform.domain.Tool;
import com.tipdm.agentplatform.domain.ToolExecutionMode;
import com.tipdm.agentplatform.repository.SkillRepository;
import com.tipdm.agentplatform.repository.ToolRepository;
import com.tipdm.agentplatform.web.error.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.sql.DataSource;

import java.io.IOException;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * T2.3 HarnessAgent 装配服务：Toolkit 注册工具、绑定工作区、注入子 Agent、装配 Postgres stateStore 并 build()。
 * Agent 实例按 agentId 缓存，配置变更后需重新装配。
 */
@Service
public class AgentAssemblyService {

    private static final Logger log = LoggerFactory.getLogger(AgentAssemblyService.class);

    private final ToolRepository toolRepository;
    private final SkillRepository skillRepository;
    private final JpaSkillRepository jpaSkillRepository;
    private final WorkspaceGenerator workspaceGenerator;
    private final SessionWorkspaceManager sessionWorkspaceManager;
    private final SessionOwnerService sessionOwnerService;
    private final DataSource dataSource;
    private final MessageBus agentScopeMessageBus;
    private final SessionActivityMiddleware sessionActivityMiddleware;
    /** 子会话孤儿工具调用修复守卫要用它判「这个子会话是不是正在跑」，在跑的一律不动。 */
    private final SessionActivityTracker sessionActivityTracker;
    private final AgentConfigRepository configRepository;
    private final FileSystemAgentLoader fileSystemAgentLoader;
    private final KnowledgeBaseService knowledgeBaseService;
    private final Map<UUID, HarnessAgent> agents = new ConcurrentHashMap<>();

    /**
     * 模型覆盖装配缓存（对话选模型）：key = agentId|provider|model|apiKey 指纹
     * （见 {@link RunModelSelection#cacheKey()}）。与默认装配分开缓存——同一智能体
     * 的默认实例（agents 配置模型）和各凭证模型的实例并存，互不驱逐；
     * 配置变更 evict(agentId) 时一并清空对应条目。
     */
    private final Map<String, HarnessAgent> modelOverrideAgents = new ConcurrentHashMap<>();
    private final Map<String, Object> modelOverrideLocks = new ConcurrentHashMap<>();

    /**
     * 各智能体装配时构建的权限策略（allow/deny/ask 规则）。
     *
     * <p>用途：框架把权限上下文<b>按会话持久化</b>在 AgentState 里，且只在会话首次创建时
     * 用装配上下文播种（agentscope-core 的 {@code freshState(initialPermissionContext, …)}）；
     * 之后每次 run 的 PermissionEngine 都只读 {@code state.getPermissionContext()}。
     * 因此平台后来新增的 ALLOW 规则对<b>已存在的会话</b>永远不生效——如实证：把
     * todo_write 加进白名单后，老会话仍因"未匹配到规则"落回框架默认 ASK（会话卡死）。
     * 平台需要按会话对账，故在此保留各智能体的策略副本。</p>
     */
    private final Map<UUID, PermissionContextState> policies = new ConcurrentHashMap<>();

    /**
     * 每个智能体的装配锁（分段互斥，替代原先的类级 synchronized）。
     *
     * <p>条目随智能体生命周期存在，与 {@link #agents} / {@link #policies} 同量级；
     * 智能体被删除时在 {@code evict} 路径一并清理。</p>
     */
    private final Map<UUID, Object> assemblyLocks = new ConcurrentHashMap<>();

    /**
     * DashScope 多模态读图配置（read_image 工具独立调用，主模型无需多模态）。
     * apiKey 与主模型同款百炼 key；留空时框架 fallback 到 DASHSCOPE_API_KEY 环境变量。
     */
    @Value("${agent-platform.dashscope.api-key:}")
    private String dashscopeApiKey;

    /** 【本地改动 #9】默认模型（agent-platform.model）的直连 key，留空则退回供应商默认（如百炼）。 */
    @Value("${agent-platform.default-model.api-key:}")
    private String defaultModelApiKey;

    /** 【本地改动 #9】默认模型的 base-url（OpenAI 兼容中转填这里），留空则走供应商默认入口。 */
    @Value("${agent-platform.default-model.base-url:}")
    private String defaultModelBaseUrl;

    /** 多模态读图模型（qwen-vl 系列），默认 qwen3-vl-plus。 */
    @Value("${agent-platform.dashscope.multimodal-model:qwen3-vl-plus}")
    private String dashscopeVlModel;

    /**
     * 【本地改动 #4】OpenAI 兼容的读图端点（自建中转/官方），三条配置齐备时优先于 DashScope。
     *
     * <p>为什么要它：框架的 DashScopeMultiModalTool 端点写死为百炼原生协议
     * （dashscope.aliyuncs.com），OpenAI 兼容中转（kuaipao 等）无法复用，导致没有百炼 key
     * 的部署读不了图。配了这三项即用 {@link PlatformImageTool}，无需百炼账号。</p>
     */
    @Value("${agent-platform.image.base-url:}")
    private String imageBaseUrl;

    /** OpenAI 兼容读图端点的 Bearer key。 */
    @Value("${agent-platform.image.api-key:}")
    private String imageApiKey;

    /** 读图模型名（走中转时用，如 qwen3-vl-plus / qwen3.8-flash）。 */
    @Value("${agent-platform.image.model:qwen3-vl-plus}")
    private String imageModel;

    /**
     * 博查（Bocha）搜索 API key：平台版 web_search 工具的数据源。
     * 框架版 web_search 硬编码 Tavily（api.tavily.com + TAVILY_API_KEY），国内环境不可用；
     * 平台版走博查（api.bochaai.com）。留空时 web_search 返回未配置错误。
     */
    @Value("${agent-platform.bocha.api-key:}")
    private String bochaApiKey;

    /**
     * 会话附件的「内联上限」（字节）：超过该大小的附件不再随用户消息展开全文，
     * 改由模型按需用 read_file / grep 读取。默认 32KB —— 约等于 8000+ 汉字的上下文，
     * 再大就会把会话历史与每轮 token 拖爆（详见 AttachmentInlineGuardMiddleware）。
     */
    @Value("${agent-platform.attachments.max-inline-bytes:32768}")
    private long attachmentsMaxInlineBytes;

    /**
     * 已展开附件内容的字符上限（兜底截断，适用于非 uploads 路径的 @path 引用）。
     */
    @Value("${agent-platform.attachments.max-inline-chars:12000}")
    private int attachmentsMaxInlineChars;

    /**
     * 单轮 ReAct 迭代上限（框架 {@code maxIters}，子智能体侧对应 {@code SubagentDeclaration.steps}）。
     *
     * <p><b>为什么必须显式设置</b>：框架默认值是 <b>10</b>，平台此前从未设置——于是编排智能体
     * 一轮里只够跑「意向表单 → plan_enter → 少量探查」，随后就被强制收尾（只能输出"进度小结"
     * 而不推进）；子智能体同样在「加载 skill + 探查」用尽 10 次后被迫返回
     * {@code BLOCKED}（分析做完了、文件没落盘）。2026-09-11 由 AgentScope Studio 的 trace
     * 定位（父/子 thinking 都写着"达到最大迭代数/迭代上限"）。</p>
     */
    @Value("${agent-platform.max-iters:50}")
    private int maxIters;

    /**
     * 工作区根目录：现配子 Agent 的文件驱动来源（{workspace-root}/{workspacePath}/subagents/*.md）。
     */
    @Value("${agent-platform.workspace-root}")
    private String workspaceRoot;

    /**
     * 产物目录名：所有产出统一写入会话工作空间下的该目录（相对路径形如 {@code artifacts/…}）。
     *
     * <p>目录名可能调整——改名只改配置（{@code agent-platform.artifacts-dir}，环境变量
     * {@code AGENT_PLATFORM_ARTIFACTS_DIR}），装配期注入的产物写入契约随之更新；
     * 文件型智能体定义（AGENTS.md / skills / subagents）里硬编码的目录名需同步修改，
     * 历史会话按旧目录名落盘的产物不受影响、产物面板照常展示。</p>
     */
    @Value("${agent-platform.artifacts-dir:artifacts}")
    private String artifactsDir;

    /**
     * 产物写入契约（平台级硬约束，随 sysPrompt 注入所有 Agent 与平台声明的子智能体）。
     *
     * <p>为什么是注入提示而不是改权限：文件系统是 ROOTED + SESSION 命名空间，会话目录内
     * 本就全可写，把写权限收窄到单一子目录需要框架按路径前缀做 PermissionRule，且会误伤
     * 框架自身的会话副本（default/、memory/ 等）；平台已有的硬约束（HITL 的 ui_gate 契约）
     * 也采用同一模式——工具注册管可用性，提示注入管不变式。</p>
     */
    private String artifactsWriteContract() {
        return "产物写入契约：本会话的全部产出（文档、数据、图片、代码等交付物）必须统一写入"
                + "会话工作空间的 " + artifactsDir + "/ 目录（相对路径形如 "
                + artifactsDir + "/<业务名>/<文件名>），禁止写在会话根目录或其它位置；"
                + "【TASK_RESULT】的 artifacts 登记同样以 " + artifactsDir + "/ 内的相对路径为准。";
    }

    /** 平台声明的子智能体正文统一追加产物写入契约（目录名从配置读取，随配置实时生效）。 */
    private String inlineBodyWithArtifactsContract(String body) {
        String base = body == null ? "" : body;
        return base.endsWith("\n")
                ? base + "\n" + artifactsWriteContract()
                : base + "\n\n" + artifactsWriteContract();
    }

    /**
     * 框架内部工具白名单：这些工具由 AgentScope Harness 自动注入，属于"智能体自治"范畴
     * （内存/会话/工作区文件/技能/任务），强制 ASK 会在 AG-UI 2.0.2 下无法恢复
     * （permission-confirm 中断不注册 outcome.interrupts，resume 必失败 → 流程卡死）。
     * 与子智能体的"轻量权限路径"（trivial context 仅走工具自身 checkPermissions）保持一致。
     */
    /**
     * 平台级模型执行配置：LLM 调用超时 + 自动重试（可配，见 application.yml
     * {@code agent-platform.model-execution}）。
     *
     * <p>背景：2026-09-03 多次出现子智能体在一次 qwen3.7-max 调用上挂死 >10 分钟
     * （PRE_REASONING 后无 POST_REASONING），父智能体因此误判死锁并 task_cancel。
     * 显式注入超时与重试后，挂死的 LLM 调用会快速失败并自动重试，
     * 任务能进入终态（COMPLETED/FAILED）从而触发 Wakeup 闭环恢复父会话。</p>
     *
     * <p>2026-09-12 放宽：长上下文/长生成（150+ 消息、核查报告级长文）单次调用易超
     * 2 分钟（B1/B2a 实测 "Model request timeout after PT2M"），默认超时 4 分钟 +
     * 3 次重试；集群可按模型负载用 AGENT_PLATFORM_MODEL_TIMEOUT_MINUTES /
     * AGENT_PLATFORM_MODEL_MAX_ATTEMPTS 覆盖。</p>
     */
    @Value("${agent-platform.model-execution.timeout-minutes:4}")
    private long modelTimeoutMinutes;

    @Value("${agent-platform.model-execution.max-attempts:3}")
    private int modelMaxAttempts;

    private ExecutionConfig modelExecutionConfig() {
        return ExecutionConfig.builder()
                .timeout(Duration.ofMinutes(modelTimeoutMinutes))
                .maxAttempts(modelMaxAttempts)
                .initialBackoff(Duration.ofSeconds(2))
                .maxBackoff(Duration.ofSeconds(30))
                .build();
    }

    /**
     * 长工具自动后台化阈值：超过该时长的工具调用（典型如 agent_spawn 同步等待子智能体）
     * 由 AsyncToolMiddleware 转为后台执行，父智能体立即收到占位提示继续推进，
     * 完成后结果经 inbox + WakeupDispatcher 自动恢复父会话，避免父智能体傻等/空转。
     */
    private static final Duration PLATFORM_ASYNC_TOOL_TIMEOUT = Duration.ofMinutes(1);

    /**
     * 工具执行超时：框架 ToolExecutor 兜底为 5 分钟（PT5M），会把「已后台化的
     * agent_spawn 子智能体执行链」也一并掐断——子智能体实际还在跑（心跳仍在更新），
     * 但任务永远进不了终态、父会话再也收不到完成唤醒，整条会话卡死（2026-09-04 复现）。
     * 放宽到 30 分钟：子智能体长任务（教材类）按自身节奏跑完，由 async 完成回调
     * 正常唤醒父会话；模型调用本身仍受 modelExecutionConfig() 的
     * 4 分钟超时 + 重试约束，不会无限挂在一个 LLM 调用上。
     */
    private static final ExecutionConfig PLATFORM_TOOL_EXECUTION_CONFIG =
            ExecutionConfig.builder()
                    .timeout(Duration.ofMinutes(30))
                    .maxAttempts(1)
                    .build();

    /**
     * execute 默认超时（秒）。框架版 execute 工具（ShellExecuteTool）默认写死 30 秒、
     * 模型漏传 timeout 即杀长命令；平台版 execute 工具（{@link PlatformShellExecuteTool}）
     * 以此值为默认。取 600 与工具执行兜底（{@link #PLATFORM_TOOL_EXECUTION_CONFIG} 30 分钟）
     * 同量级——更长任务的模型应走 execute 的 timeout 参数显式声明。
     */
    static final int SHELL_EXECUTE_TIMEOUT_SECONDS = 600;

    /** execute 输出捕获上限（字节）：超限截断并附 truncated 标记，防单条命令撑爆上下文。 */
    static final int SHELL_EXECUTE_MAX_OUTPUT_BYTES = 100_000;

    /** 定义区只读层单文件读取上限（MB）：AGENTS.md / skills 均为小文本，10MB 足够且防异常大文件。 */
    static final int DEFINITION_READ_MAX_FILE_SIZE_MB = 10;

    /**
     * 上下文压缩（Compaction）保真提示词。
     *
     * <p>框架默认装配 {@code CompactionMiddleware}，默认 50 条消息即触发自动摘要、仅保留
     * 20 条原始消息（agentscope-harness CompactionConfig 默认值）。长流程下早期轮次的
     * {@code 【TASK_RESULT】} / artifacts 登记会被摘要浓缩——纯会话隔离契约（父编排按
     * 登记路径读取产物）依赖这些字段逐字保留，故摘要必须原样保全契约字段。</p>
     *
     * <p><b>必须包含 {@code {messages}} 占位符</b>（框架契约，见 CompactionConfig
     * DEFAULT_SUMMARY_PROMPT 的 Javadoc："Must contain {messages}"）：Compactor 用
     * {@code summaryPrompt.replace("{messages}", formatted)} 把格式化后的对话历史注入。
     * 2026-09-12 教材会话实测：此前版本漏掉占位符，replace 落空，摘要模型只收到指令
     * 没有历史，产出「未提供可压缩的对话历史内容」——整段上下文被压缩却没换来任何摘要。</p>
     */
    private static final String COMPACTION_SUMMARY_PROMPT =
            "把对话历史压缩为中文摘要。以下内容必须【逐字保留】，不得省略、改写或归并："
                    + "1) 所有【TASK_RESULT】块中的 status / completed / in_progress / remaining / "
                    + "next_action / resumable / missing_artifacts 字段及其取值；"
                    + "2) artifacts 清单中的每一个文件路径（相对路径与运行态根绝对路径一并保留）；"
                    + "3) 阶段状态机进度：已通过/未通过的闸门结论、已完成的阶段、当前阶段；"
                    + "4) 子智能体的 agent_key / task_id / 会话目录。"
                    + "其余过程性内容（探查、试错、重复输出）可以压缩，但不许编造任何路径与状态。"
                    + "\n\n【待压缩的对话历史】\n{messages}";

    /**
     * 上下文压缩触发阈值（消息条数）。框架默认 50 条消息即触发自动摘要、仅保留 20 条原始
     * 消息；教材类编排一轮约 30~60 轮消息，默认值会在流程中途触发，把早期轮次的
     * {@code 【TASK_RESULT】} / artifacts 登记浓缩掉。
     *
     * <p>曾取 150 把触发点推迟到一轮流程之外——<b>2026-09-29 实测证明这个方向是错的</b>：
     * 框架的 {@code TokenCounterUtil} 用 {@code CHARS_PER_TOKEN = 2.5} 估算 token（按英文调的），
     * 而中文约 1 字符 = 1 token，<b>中文上下文被低估约 2.5 倍</b>。阈值调大后压缩器迟迟不动手，
     * 会话状态涨到 1,544,446 字符（≈150 万 tokens），模型侧直接返回
     * {@code 400 Range of input length should be [1, 983616]}（= 1M 上下文 − 16,384 输出），
     * 前端还会把它显示成「会话状态已失效」，整条链路跑不下去。
     * 现降回 60：既然 token 估算不可靠，就让它按条数早触发。</p>
     *
     * <p>降阈值不再有断链风险——{@link #COMPACTION_SUMMARY_PROMPT} 已按「逐字保留
     * 【TASK_RESULT】/artifacts/闸门/agent_key」定制，原先靠调大阈值来保契约的理由已由提示词接管。</p>
     */
    private static final int COMPACTION_TRIGGER_MESSAGES = 60;

    /**
     * 压缩后保留的原始消息条数（框架默认 20）。曾取 40「兼顾保真与上下文占用」——但实测那次
     * 触发时 43 条消息里保留了 42 条，等于没压，是上面 400 的直接成因之一。
     * 回到框架默认 20，让压缩真正腾出空间；契约保真由 {@link #COMPACTION_SUMMARY_PROMPT} 兜。
     */
    private static final int COMPACTION_KEEP_MESSAGES = 20;

    /**
     * 大工具结果转存阈值（字符数），超限的工具输出由 ToolResultEviction 搬到
     * {@code large_tool_results/} 并只留预览（框架默认 80_000）。承载平台契约的工具已在
     * {@link #COMPACTION_EVICTION_EXCLUDED_TOOLS} 排除，余下工具（execute 等）输出达到此值才转存。
     *
     * <p>曾取 200_000；2026-09-29 实测下调到 40_000——中文 token 被框架低估 2.5 倍
     * （见 {@link #COMPACTION_TRIGGER_MESSAGES}），任其把大块内容留在上下文里会直接顶穿
     * 模型输入上限。宁可多转存、让模型按需读 {@code large_tool_results/}。</p>
     */
    private static final int TOOL_RESULT_EVICTION_MAX_CHARS = 40_000;

    /**
     * 大工具结果不转存清单：这些工具的输出承载平台契约（子智能体汇报、任务结果、
     * 登记/清单），被 ToolResultEviction 搬到 {@code large_tool_results/} 后模型只见 2K
     * 预览而不知道去读转存文件，导致【TASK_RESULT】断链。
     *
     * <p>2026-09-29 把 {@code read_file} 移出本名单：它是**唯一能一次性读进大文件**的工具，
     * 留在名单里意味着读一个几百 KB 的产物就永久驻留上下文、永不转存——这正是会话状态涨到
     * 150 万字符的主因之一。转存后模型仍能按预览里的路径去 {@code large_tool_results/} 读全文。</p>
     */
    private static final Set<String> COMPACTION_EVICTION_EXCLUDED_TOOLS =
            Set.of(
                    "write_file", "edit_file", "list_files",
                    "memory_search", "memory_get", "session_search",
                    "agent_spawn", "agent_send", "agent_list",
                    "task_output", "task_list", "wait_async_results",
                    "grep_files", "glob_files");

    private static final List<String> FRAMEWORK_INTERNAL_TOOLS =
            List.of(
                    "memory_save", "memory_get", "memory_search",
                    "session_search", "session_list", "session_history",
                    "read_file", "write_file", "edit_file",
                    "grep_files", "glob_files", "list_files",
                    "execute",
                    "load_skill_through_path", "read_skill",
                    "agent_generate", "agent_list", "agent_send",
                    "task_output", "task_cancel", "task_list", "wait_async_results",
                    // 联网只读查询：bocha_web_search 是平台博查实现（见
                    // PlatformWebSearchTool）；web_fetch 拉取指定 URL。二者均只读且是
                    // 资料查找类子任务的主通道。框架对子智能体只传播 DENY 规则（ALLOW
                    // 不继承），后台子任务一旦 ASK 无人能应答——确认卡片浮到前端但
                    // resume 送不到子任务，任务永久挂起（2026-09-12 实测）。故直接放行。
                    // 框架版 web_search（Tavily）同样放行：缺 key 时返回错误文本无害。
                    "web_search", "web_fetch", "bocha_web_search",
                    // Plan / 任务清单（enablePlanMode + enableTaskList 注册）：必须放行，
                    // 否则 todo_write 触发 permission-ASK 等待人工确认，AG-UI 下无人应答即卡死
                    // （2026-09-11 实测：plan_exit 后模型调用 todo_write，回合结束且无结果）
                    "plan_enter", "plan_write", "plan_exit", "todo_write", "skill_manage");

    /**
     * Names owned by the platform runtime.  A database row with one of these
     * names must not be allowed to override the built-in implementation or
     * permission policy (in particular ui_gate must never become ASKING).
     */
    private static final Set<String> PLATFORM_TOOL_NAMES = Set.of(
            UiTools.FORM_TOOL, UiTools.CARD_TOOL, UiTools.FORM_ADVANCED_TOOL,
            UiTools.GATE_TOOL, ImageTools.READ_IMAGE_TOOL, "agent_spawn",
            "task_output", "wait_async_results", "agent_send", "task_cancel",
            "task_list", "agent_list");

    public AgentAssemblyService(
            ToolRepository toolRepository,
            SkillRepository skillRepository,
            JpaSkillRepository jpaSkillRepository,
            WorkspaceGenerator workspaceGenerator,
            SessionWorkspaceManager sessionWorkspaceManager,
            SessionOwnerService sessionOwnerService,
            DataSource dataSource,
            MessageBus agentScopeMessageBus,
            SessionActivityMiddleware sessionActivityMiddleware,
            SessionActivityTracker sessionActivityTracker,
            AgentConfigRepository configRepository,
            FileSystemAgentLoader fileSystemAgentLoader,
            KnowledgeBaseService knowledgeBaseService) {
        this.toolRepository = toolRepository;
        this.skillRepository = skillRepository;
        this.jpaSkillRepository = jpaSkillRepository;
        this.workspaceGenerator = workspaceGenerator;
        this.sessionWorkspaceManager = sessionWorkspaceManager;
        this.sessionOwnerService = sessionOwnerService;
        this.dataSource = dataSource;
        this.agentScopeMessageBus = agentScopeMessageBus;
        this.sessionActivityMiddleware = sessionActivityMiddleware;
        this.sessionActivityTracker = sessionActivityTracker;
        this.configRepository = configRepository;
        this.fileSystemAgentLoader = fileSystemAgentLoader;
        this.knowledgeBaseService = knowledgeBaseService;
    }

    private static void allowFrameworkInternalTools(PermissionContextState.Builder permissionBuilder) {
        for (String name : FRAMEWORK_INTERNAL_TOOLS) {
            permissionBuilder.addAllowRule(
                    name, new PermissionRule(name, null, PermissionBehavior.ALLOW, "platform-policy"));
        }
    }

    /**
     * 装配（带缓存）智能体。
     *
     * <p><b>并发</b>：原先整个方法带类级 {@code synchronized}，而装配含多次 DB 查询、
     * {@code createDirectories} 与<b>全量文件复制</b>（秒级），于是所有智能体、所有请求
     * 串行 —— 冷启动或缓存失效时整平台对话互相阻塞。现改为按 agentId 分段互斥：
     * 只有「同一个智能体」的并发装配排队，不同智能体可并行装配。</p>
     */
    public HarnessAgent assemble(AgentConfig config) {
        UUID id = config.getId();
        HarnessAgent cached = agents.get(id);
        if (cached != null) {
            return cached;
        }
        Object lock = assemblyLocks.computeIfAbsent(id, key -> new Object());
        synchronized (lock) {
            // 双重检查：等锁期间可能已有其他线程完成装配并写入缓存
            HarnessAgent assembled = agents.get(id);
            if (assembled != null) {
                return assembled;
            }
            return doAssemble(config);
        }
    }

    /**
     * AG-UI run 入口装配（对话选模型）：当前请求线程持有 {@link RunModelSelection}
     * 时，用「凭证 apiKey/baseUrl + 所选模型名」构建/取回覆盖实例；否则走默认装配。
     * 由 AG-UI 注册表工厂在每次 run 请求时调用（请求线程与
     * PlatformAguiRuntimeContextResolver 设置 ThreadLocal 的线程相同）。
     */
    public HarnessAgent assembleForRun(AgentConfig config) {
        RunModelSelection selection = RunModelSelection.current();
        if (selection == null) {
            return assemble(config);
        }
        return assembleWithModelOverride(config, selection);
    }

    /**
     * 用凭证模型装配（带缓存，按 selection.cacheKey 隔离）。会话状态仍走
     * PostgresAgentStateStore（按 sessionId 读写），与默认实例共享同一会话数据，
     * 用户中途切换模型不丢上下文；子智能体仍用各自配置的模型（见 doAssemble）。
     */
    private HarnessAgent assembleWithModelOverride(AgentConfig config, RunModelSelection selection) {
        String cacheKey = config.getId() + "|" + selection.cacheKey();
        HarnessAgent cached = modelOverrideAgents.get(cacheKey);
        if (cached != null) {
            return cached;
        }
        Object lock = modelOverrideLocks.computeIfAbsent(cacheKey, key -> new Object());
        synchronized (lock) {
            HarnessAgent existing = modelOverrideAgents.get(cacheKey);
            if (existing != null) {
                return existing;
            }
            String modelName = selection.provider() + ":" + selection.model();
            log.info("Assembling model-override agent {} with {} (credential-backed)",
                    config.getId(), modelName);
            Model overrideModel = ModelRegistry.resolve(modelName, ModelCreationContext.builder()
                    .apiKey(selection.apiKey())
                    .baseUrl(selection.baseUrl())
                    .build());
            // 覆盖实例不进默认 agents 缓存（否则会顶掉配置模型）；policies 复用默认
            // 装配的权限策略内容（同一 config 构建结果一致），对账链路不受影响。
            HarnessAgent agent = doAssemble(config, overrideModel);
            modelOverrideAgents.put(cacheKey, agent);
            return agent;
        }
    }

    /**
     * 给装配器设「默认模型」——即 {@code agent-platform.model} 那一条。
     *
     * <p>【本地改动 #8】为什么不能直接把模型名交给框架：{@code .model(String)} 只是记下名字，
     * 框架在**首次调用**时才用 {@code ModelRegistry.resolve(name)} 把它实例化，而那条路是用
     * {@code System.getenv} 取密钥的（dashscope → {@code DASHSCOPE_API_KEY}，openai →
     * {@code OPENAI_API_KEY}）。那是**操作系统环境变量**——本包把 .env 当配置文件读
     * （本地改动 #7），值只进 Spring 配置系统，{@code getenv} 看不见，于是默认模型装配必抛
     * {@code IllegalStateException: Environment variable DASHSCOPE_API_KEY is required to
     * auto-create model} → 任何触碰装配的请求 500。</p>
     *
     * <p>所以这里显式解析成 Model 实例，密钥取自 Spring 配置
     * {@code agent-platform.dashscope.api-key}（其值可由 .env 作为属性提供，无需真环境变量）。
     * 解析失败时直接终止装配并报告配置原因，禁止回退到框架的系统环境变量自动解析，
     * 避免把平台配置问题伪装成 OPENAI_API_KEY / DASHSCOPE_API_KEY 缺失。</p>
     */
    private void applyDefaultModel(HarnessAgent.Builder builder, String modelSpec) {
        if (modelSpec == null || modelSpec.isBlank()) {
            return;
        }
        try {
            ModelCreationContext.Builder ctx = ModelCreationContext.builder();
            if (isNotBlank(defaultModelApiKey)) {
                // 本地改动 #9：默认模型的直连凭据（本环境 = kuaipao 中转）。
                ctx.apiKey(defaultModelApiKey);
                if (isNotBlank(defaultModelBaseUrl)) {
                    ctx.baseUrl(defaultModelBaseUrl);
                }
            } else if (modelSpec.startsWith("dashscope:") && isNotBlank(dashscopeApiKey)) {
                // 没配 default-model 时退回百炼原生：key 取 agent-platform.dashscope.api-key
                ctx.apiKey(dashscopeApiKey);
            }
            builder.model(ModelRegistry.resolve(modelSpec, ctx.build()));
            log.info("默认模型 {} 已显式解析（baseUrl={}）", modelSpec,
                    isNotBlank(defaultModelBaseUrl) ? defaultModelBaseUrl : "(供应商默认)");
        } catch (RuntimeException e) {
            throw new IllegalStateException(
                    "默认模型 " + modelSpec + " 无法用平台配置解析，请检查 AGENT_PLATFORM_DEFAULT_API_KEY "
                            + "与 AGENT_PLATFORM_DEFAULT_BASE_URL（或所选模型凭证）",
                    e);
        }
    }

    private HarnessAgent doAssemble(AgentConfig config) {
        return doAssemble(config, null);
    }

    private HarnessAgent doAssemble(AgentConfig config, Model modelOverride) {
        boolean fileBased = config.isFileBased();
        log.info("Assembling {} agent: {} (workspace={})",
                fileBased ? "FILE-BASED" : "DB", config.getName(), config.getWorkspacePath());

        // 1. 加载数据库资源（仅 DB 型 Agent）
        List<Tool> tools = fileBased ? List.of() : loadTools(config);
        List<Skill> skills = fileBased ? List.of() : loadSkills(config);
        List<SubagentDeclaration> subagentDeclarations = fileBased ? List.of() : loadSubagentDeclarations(config);

        // 2. 构建 Toolkit（平台 UI 工具 + 数据库工具）
        Toolkit toolkit = buildToolkit(tools);

        // 3. 构建权限（平台策略 + 数据库工具权限）
        PermissionContextState permission = buildPermissions(tools);

        // 4. 构建 StateStore
        PostgresAgentStateStore stateStore = buildStateStore();

        // 5. 构建运行态文件系统规格（SESSION 隔离；可写根 / 上下文根统一在 runtimes/{agentId}）
        LocalFilesystemSpec runtimeFilesystem = buildRuntimeFilesystemSpec(config);

        // 6. 文件型 Agent 模型必填校验
        if (fileBased && (config.getModel() == null || config.getModel().isBlank())) {
            throw new IllegalStateException(
                    "File-based agent '" + config.getName() + "' has no model configured "
                            + "(agent-platform.model must be set)");
        }
        HarnessAgent.Builder builder = buildAgentBuilder(config, toolkit, permission, stateStore, runtimeFilesystem);
        // 对话选模型：凭证模型实例后置覆盖 buildAgentBuilder 里的配置模型字符串
        //（.model(Model) 同时写给外层 Builder 与 inner ReActAgent.Builder，后写生效）。
        if (modelOverride != null) {
            builder.model(modelOverride);
        }

        // 7. 注入技能与子智能体
        if (!skills.isEmpty()) {
            builder.enableSkills(skills.stream().map(Skill::getName).toArray(String[]::new));
        }
        for (SubagentDeclaration decl : subagentDeclarations) {
            builder.subagent(decl);
        }

        // 8. 可选特性（Plan / Skill 沉淀）
        applyOptionalFeatures(builder, config);

        // 9. 构建并缓存
        HarnessAgent agent = builder.build();
        agents.put(config.getId(), agent);
        policies.put(config.getId(), permission);
        log.info("Assembled {}HarnessAgent '{}' ({}), tools={}, skills={}, subagents={}",
                fileBased ? "file-based " : "", config.getName(), config.getId(),
                tools.size(), skills.size(), subagentDeclarations.size());
        return agent;
    }

    /** 该智能体装配时的权限策略；未装配返回 {@code null}。 */
    public PermissionContextState policyPermissions(UUID agentId) {
        return agentId == null ? null : policies.get(agentId);
    }

    // ======================== 装配辅助方法 ========================

    /**
     * 从数据库加载 Agent 配置的工具列表。
     *
     * @param config Agent 配置
     * @return 工具列表，未配置时返回空列表
     */
    private List<Tool> loadTools(AgentConfig config) {
        return config.getToolIds().isEmpty()
                ? List.of()
                : toolRepository.findAllById(config.getToolIds());
    }

    /**
     * 从数据库加载 Agent 配置的技能列表。
     *
     * @param config Agent 配置
     * @return 技能列表，未配置时返回空列表
     */
    private List<Skill> loadSkills(AgentConfig config) {
        return config.getSkillIds().isEmpty()
                ? List.of()
                : skillRepository.findAllById(config.getSkillIds());
    }

    /**
     * 加载子智能体并解析为 AgentScope {@link SubagentDeclaration} 列表。
     * 现配子 Agent 存数据库（agent_configs.inline_subagents），装配期直接转换。
     *
     * @param config Agent 配置
     * @return 子智能体声明列表，未配置时返回空列表
     */
    private List<SubagentDeclaration> loadSubagentDeclarations(AgentConfig config) {
        List<SubagentDeclaration> declarations = new ArrayList<>();
        // 现配方式（数据库存储）：inline_subagents 列，随 Agent 配置整体读写。
        List<Subagent> inlineSubagents = config.getInlineSubagents() == null
                ? List.of()
                : config.getInlineSubagents();
        for (Subagent subagent : inlineSubagents) {
            if (subagent.prompt() == null || subagent.prompt().isBlank()) {
                continue;
            }
            declarations.add(toSubagentDeclaration(new SubagentSpec(
                    subagent.name(),
                    subagent.description(),
                    subagent.prompt(),
                    subagent.tools(),
                    subagent.model(),
                    null, null, null, null,
                    subagent.steps(),
                    false, "subagent", null)));
        }
        return declarations;
    }

    /**
     * 构建 Toolkit：数据库工具 + 平台 UI 工具（form / card / advancedForm / gate）。
     */
    private Toolkit buildToolkit(List<Tool> tools) {
        Toolkit toolkit = new Toolkit();
        for (Tool tool : tools) {
            // Built-ins are registered below.  Do not let a stale/duplicate
            // DB row shadow them (or turn a UI gate into a permission ASK).
            if (PLATFORM_TOOL_NAMES.contains(tool.getName())) {
                continue;
            }
            toolkit.registerTool(new PlatformTool(tool));
        }
        toolkit.registerTool(UiTools.formTool());
        toolkit.registerTool(UiTools.cardTool());
        toolkit.registerTool(UiTools.advancedFormTool());
        toolkit.registerTool(UiTools.gateTool());
        // 博查版搜索工具 bocha_web_search：不与框架 web_search 同名——框架 build() 对
        // toolkit 深拷贝后无条件注册 Tavily 版 web_search（后注册覆盖同名者），同名覆盖
        // 在任何时机都不可靠。用独立名字注册 + 在需要搜索的子智能体定义（tools 白名单）
        // 里引用 bocha_web_search 即可精确启用；框架版 web_search 保留（缺 key 时返回
        // 错误文本，无害）。BOCHA_API_KEY 未配置时返回未配置错误。
        toolkit.registerTool(new PlatformWebSearchTool(bochaApiKey));
        // 读图工具：让纯文本主模型也能通过独立多模态模型「看」图（导图/视觉素材内容核对）
        //
        // 【本地改动 #3/#4】上游无条件注册 DashScope 版，而它的构造器在 apiKey 为空时直接抛
        // IllegalArgumentException —— 结果是：只要没配 DASHSCOPE_API_KEY，**任何触碰 Agent 装配
        // 的接口都会 500**（转录、对话、管理全废），平台等于不可用。
        // 现改为按能力择优注册：
        //   1) 配了 agent-platform.image.*（OpenAI 兼容端点，如自建中转）→ PlatformImageTool；
        //   2) 否则配了 DashScope key → 框架版（百炼原生协议）；
        //   3) 都没有 → 跳过注册并告警，平台照常可用，只是智能体读不了图。
        if (isNotBlank(imageBaseUrl) && isNotBlank(imageApiKey)) {
            toolkit.registerTool(PlatformImageTool.build(imageBaseUrl, imageApiKey, imageModel));
            log.info("read_image 走 OpenAI 兼容端点：{}（模型 {}）", imageBaseUrl, imageModel);
        } else if (isNotBlank(dashscopeApiKey)) {
            toolkit.registerTool(ImageTools.readImageTool(dashscopeApiKey, dashscopeVlModel));
        } else {
            log.warn("未配置读图端点（agent-platform.image.base-url/api-key 或 DASHSCOPE_API_KEY）："
                    + "跳过注册 read_image 工具（智能体将无法读图，页码图里的公式只能依赖 PDF 文本层）。"
                    + "配置后重启即可启用。");
        }
        // 会话知识库检索：检索范围由 RuntimeContext 里的 SessionKnowledgeRef 决定
        // （按会话挂库，装配期不感知），详见 KnowledgeSearchTool 类注释。
        toolkit.registerTool(new KnowledgeSearchTool(knowledgeBaseService));
        return toolkit;
    }

    /** 非空判断（配置项多为 null 或空串两种"未配置"形态）。 */
    private static boolean isNotBlank(String value) {
        return value != null && !value.isBlank();
    }

    /**
     * 构建权限上下文：UI 工具放行 + agent_spawn/异步任务工具放行 + 框架内部工具放行 + 数据库工具按配置决定 ASK/ALLOW。
     */
    private PermissionContextState buildPermissions(List<Tool> tools) {
        PermissionContextState.Builder builder = PermissionContextState.builder()
                .mode(PermissionMode.DEFAULT);

        // 平台 UI 工具永久放行
        builder.addAllowRule(UiTools.FORM_TOOL,
                new PermissionRule(UiTools.FORM_TOOL, null, PermissionBehavior.ALLOW, "platform-ui"));
        builder.addAllowRule(UiTools.CARD_TOOL,
                new PermissionRule(UiTools.CARD_TOOL, null, PermissionBehavior.ALLOW, "platform-ui"));
        builder.addAllowRule(UiTools.FORM_ADVANCED_TOOL,
                new PermissionRule(UiTools.FORM_ADVANCED_TOOL, null, PermissionBehavior.ALLOW, "platform-ui"));
        builder.addAllowRule(UiTools.GATE_TOOL,
                new PermissionRule(UiTools.GATE_TOOL, null, PermissionBehavior.ALLOW, "platform-ui"));

        // 读图工具：只读、无副作用，永久放行
        builder.addAllowRule(ImageTools.READ_IMAGE_TOOL,
                new PermissionRule(ImageTools.READ_IMAGE_TOOL, null, PermissionBehavior.ALLOW, "platform-ui"));

        // 会话知识库检索工具：只读、无副作用，永久放行（范围受 RuntimeContext 与会话关联约束，
        // 检索内部逐个 requireVisible；避免每次调用都弹 ASK 挂起整轮 run）。
        builder.addAllowRule(KnowledgeSearchTool.TOOL_NAME,
                new PermissionRule(KnowledgeSearchTool.TOOL_NAME, null, PermissionBehavior.ALLOW, "platform-ui"));

        // agent_spawn（子智能体委派工具）永久放行
        builder.addAllowRule("agent_spawn",
                new PermissionRule("agent_spawn", null, PermissionBehavior.ALLOW, "platform-policy"));

        // AgentScope 异步任务平台工具，永久 ALLOW（框架内部总线，无需 ASK）
        for (String name : List.of("task_output", "wait_async_results", "agent_send",
                "task_cancel", "task_list", "agent_list")) {
            builder.addAllowRule(name,
                    new PermissionRule(name, null, PermissionBehavior.ALLOW, "platform-policy"));
        }

        // 框架内部工具放行，避免 AG-UI 2.0.2 下 permission-confirm 不可恢复导致流程卡死
        allowFrameworkInternalTools(builder);

        // 数据库工具：按 executionMode 与 askConfirmation 决定 ASK 或 ALLOW
        for (Tool tool : tools) {
            if (PLATFORM_TOOL_NAMES.contains(tool.getName())) {
                continue;
            }
            PermissionRule rule = new PermissionRule(
                    tool.getName(),
                    null,
                    tool.getExecutionMode() == ToolExecutionMode.internal && tool.isAskConfirmation()
                            ? PermissionBehavior.ASK
                            : PermissionBehavior.ALLOW,
                    "platform-policy");
            if (rule.behavior() == PermissionBehavior.ASK) {
                builder.addAskRule(tool.getName(), rule);
            } else {
                builder.addAllowRule(tool.getName(), rule);
            }
        }
        return builder.build();
    }

    /**
     * 构建会话状态库，统一使用 {@code public} schema。
     *
     * <p>用平台子类 {@link VersionSafePostgresAgentStateStore} 替换框架实现，修掉
     * {@code saveIfVersion(expectedVersion = -1)} 分支用抽象 {@code State.class} 回读导致的必崩
     * （2026-09-30 唤醒 run 收尾持久化失败 → inbox hint 消费不掉 → 每 30–60s 反复唤醒烧调用）。</p>
     *
     * <p>构造参数与原先经框架 builder 取值完全一致：schema {@code public}、
     * tableName 取框架 builder 的默认值 {@code agentscope_sessions}、createIfNotExist {@code true}。
     * 表名是框架的默认常量，将来升级框架时需同步核对。</p>
     *
     * @return 会话状态库实例（PostgresAgentStateStore 子类）
     */
    private PostgresAgentStateStore buildStateStore() {
        return new VersionSafePostgresAgentStateStore(dataSource, "public", "agentscope_sessions", true);
    }

    /**
     * 构建运行态文件系统规格：{@code runtimes/{agentId}} 为可写根、SESSION 命名空间，
     * 定义区作为只读下层。
     *
     * <p>文件工具语义由 {@link RuntimeLocalFilesystemSpec#toFilesystem} 自管：
     * 可写上层 = runtimes/{agentId}（ROOTED + SESSION 命名空间，shell cwd = 运行态根）；
     * 定义区作为只读下层，AGENTS.md / skills / subagents 仍可读、不可写。</p>
     *
     * <p>builder.workspace 指向 runtimes/{agentId}/.harness 而非定义区或运行根：
     * 避免 pathNormalizer 把产物绝对路径剥成相对路径后叠加 SESSION 命名空间
     * （曾导致子智能体产物落进 runtimes/{agentId}/sub-xxx/{sessionId}/全局DB 的双重嵌套）。</p>
     */
    private LocalFilesystemSpec buildRuntimeFilesystemSpec(AgentConfig config) {
        Path runtimeRoot = sessionWorkspaceManager.resolveRuntimeRoot(config.getId().toString());
        Path definitionDir = resolveDefinitionDir(config);
        return new RuntimeLocalFilesystemSpec(runtimeRoot, definitionDir);
    }

    /**
     * 运行态文件系统：{@code runtimes/{agentId}} 为可写根、SESSION 命名空间，定义区只读下层。
     *
     * <p><b>为什么由平台直接构造 {@link AbstractFilesystem} 并以
     * {@code builder.abstractFilesystem(...)} 交给 harness</b>（而不是交
     * {@code LocalFilesystemSpec} 让 harness 自行推导）：官方 harness 只在子智能体
     * {@code WorkspaceMode.SHARED} 且父级存在<b>后端</b>（sandbox / abstractFilesystem）时
     * 才把后端传给子智能体，ISOLATED 分支才会克隆父级 {@code LocalFilesystemSpec}
     * （且只克隆 project / mode / additionalRoots，丢失 SESSION 命名空间与只读定义层）。
     * 本平台的子智能体是 SHARED（与父共享同一根、各自会话命名空间），因此必须由平台
     * 构造好后端交给 harness —— 这正是框架为本地文件系统提供的官方入口。</p>
     */
    private static final class RuntimeLocalFilesystemSpec extends LocalFilesystemSpec {

        private final Path runtimeRoot;
        private final Path definitionDir;

        RuntimeLocalFilesystemSpec(Path runtimeRoot, Path definitionDir) {
            this.runtimeRoot = runtimeRoot.toAbsolutePath().normalize();
            this.definitionDir = definitionDir.toAbsolutePath().normalize();
            project(this.runtimeRoot);
            additionalRoots(List.of(this.definitionDir));
            isolationScope(IsolationScope.SESSION);
        }

        @Override
        public AbstractFilesystem toFilesystem(Path workspace, NamespaceFactory nsFactory) {
            PathPolicy runtimePolicy = PathPolicy.of(List.of(runtimeRoot));
            // 只给 PATH：壳层环境必须**非空**才会被框架清空后重建
            // （LocalFilesystemWithShell 只在 env 非空时 clear+putAll），空表会让子进程
            // 直接继承后端进程的全部环境变量（含 API key 之类），那是必须避免的。
            Map<String, String> env = ShellEnvResolver.baseEnvironment();
            // 会话级路径闸门（2026-10-09）：框架对绝对路径的放行范围是整个 agent 运行根，
            // 任一任务都能读写别人会话的产物；子类收紧到「自己会话 + 同账号会话树 + .harness」。
            LocalFilesystemWithShell upper = new SessionScopedShellFilesystem(
                    runtimeRoot,
                    LocalFsMode.ROOTED,
                    runtimePolicy,
                    SHELL_EXECUTE_TIMEOUT_SECONDS,     // execute 超时（秒）
                    SHELL_EXECUTE_MAX_OUTPUT_BYTES,    // execute 输出上限（字节）
                    env,            // 仅 PATH，不透传宿主机环境
                    false,          // inheritEnv=false
                    nsFactory,      // SESSION 命名空间
                    // shell cwd 传 null ⇒ 框架按 RuntimeContext 解析为本会话目录
                    // （写死 runtimeRoot 会让 execute 的相对路径落到所有会话平铺的那一层）
                    null);          // shell cwd：本会话目录
            // 定义区只读下层：PathPolicy 必须把 runtimeRoot 一并列入允许根——框架
            // OverlayFilesystem 合并 ls/read 时会对上下层同时求值，下层 LocalFilesystem 对
            // 「不在自己 allowed roots 内的绝对路径」抛 SecurityException 而非返回 not-found，
            // 该异常会冒泡成文件工具失败（2026-09-11 实测：父编排按契约读子会话产物
            // runtimes/{id}/sub-*/… 时报 "not within an allowed root. Filesystem root:
            // workspace/agents/…"）。把 runtimeRoot 列入 lower 允许根后：跨层读取由上层
            // 命中、下层求值静默返回不存在，契约恢复；定义区仍受 ROOTED + 该 policy 约束
            // （它只允许 definitionDir 与 runtimeRoot 两个根，其余宿主路径依旧拒绝）。
            PathPolicy definitionPolicy = PathPolicy.of(List.of(definitionDir, runtimeRoot));
            LocalFilesystem lower =
                    new LocalFilesystem(
                            definitionDir,
                            LocalFsMode.ROOTED,
                            definitionPolicy,
                            DEFINITION_READ_MAX_FILE_SIZE_MB,
                            null);
            return OverlayFilesystem.of(upper, lower);
        }
    }

    /**
     * 把定义区 skills/ 复制到 .harness/skills（运行态只读缓存）。
     *
     * <p>技能脚本经 execute（真实 shell）以绝对路径运行，而 Layer4 WorkspaceSkillRepository
     * 的文件根是 workspace/skills（= runtimes/{agentId}/.harness/skills）；若该目录不存在，
     * load_skill_through_path 返回的 files-root 在宿主盘上不可达（cd/python3 失败、审核降级）。
     * 定义区 skills 作为只读下层只对文件工具可见，因此装配期把定义区 skills 复制一份到
     * .harness/skills，保证真实 shell 可访问。复制是幂等全量刷新（约数百 KB）。</p>
     */
    private void copyDefinitionSkills(Path harnessWorkspace, Path definitionDir) throws IOException {
        Path src = definitionDir.resolve("skills");
        if (!Files.isDirectory(src)) {
            return;
        }
        Path dst = harnessWorkspace.resolve("skills");
        if (Files.exists(dst)) {
            try (java.util.stream.Stream<Path> walk = Files.walk(dst)) {
                for (Path p : walk.sorted(java.util.Comparator.reverseOrder()).toList()) {
                    Files.deleteIfExists(p);
                }
            }
        }
        try (java.util.stream.Stream<Path> walk = Files.walk(src)) {
            for (Path p : walk.toList()) {
                Path target = dst.resolve(src.relativize(p).toString());
                if (Files.isDirectory(p)) {
                    Files.createDirectories(target);
                } else {
                    Files.createDirectories(target.getParent());
                    Files.copy(p, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.COPY_ATTRIBUTES);
                }
            }
        }
        log.info("Copied definition skills -> {}", dst);
    }

    /**
     * 平台版 {@code execute} 工具（替代框架 {@code ShellExecuteTool}）。
     *
     * <p>框架版把默认超时写死为 <b>30 秒</b>（{@code ShellExecuteTool.execute}：
     * {@code timeout == null ? 30 : timeout}），模型漏传 timeout 时任何超过 30 秒的命令
     * （依赖安装、构建、数据处理）都会被 {@code destroyForcibly()} 杀掉；2026-09-11 实测
     * 模型同轮并行两次 execute，未带 timeout 的那次在 30 秒报
     * {@code Command timed out after 30 seconds (custom timeout)}。平台版默认取
     * {@link #SHELL_EXECUTE_TIMEOUT_SECONDS}（600 秒），与工具执行兜底
     * （{@link #PLATFORM_TOOL_EXECUTION_CONFIG} 30 分钟）同量级；模型显式传入的 timeout
     * 仍然优先。输出格式与框架版保持一致（Exit code + 输出 + truncated 标记），
     * 不改变任何下游解析。</p>
     *
     * <p>装配：{@link #buildAgentBuilder} 中在文件系统后端构造后注册本工具，并调用
     * {@code builder.disableShellTool()} 阻止框架再注册同名工具（先注册者生效/覆盖均
     * 不可靠，直接禁掉框架版最稳）。</p>
     */
    public static final class PlatformShellExecuteTool {

        private final AbstractSandboxFilesystem sandbox;

        /** 会话工作区解析：把会话目录 .env.local 作为 shell 前缀注入（每个任务一份环境，互不影响）。 */
        private final SessionWorkspaceManager sessionWorkspaceManager;

        PlatformShellExecuteTool(AbstractSandboxFilesystem sandbox,
                                 SessionWorkspaceManager sessionWorkspaceManager) {
            this.sandbox = sandbox;
            this.sessionWorkspaceManager = sessionWorkspaceManager;
        }

        /**
         * @param runtimeContext 框架注入的每轮运行上下文（非模型参数），可能为 null
         */
        @io.agentscope.core.tool.Tool(
                name = "execute",
                description =
                        "Execute a shell command. Use for git, npm, build, test, and other terminal"
                            + " operations. Returns combined output and exit code. If a dedicated tool"
                            + " exists (e.g., read_file, write_file), you MUST use it instead of shell"
                            + " commands. For long-running commands pass an explicit timeout (seconds);"
                            + " the default is 600s.")
        public String execute(
                RuntimeContext runtimeContext,
                @ToolParam(name = "command", description = "Shell command to execute") String command,
                @ToolParam(
                                name = "working_directory",
                                description =
                                        "Working directory (relative to your session directory, optional)",
                                required = false)
                        String workingDirectory,
                @ToolParam(
                                name = "timeout",
                                description =
                                        "Timeout in seconds (default: 600, max: 3600)",
                                required = false)
                        Integer timeout) {
            if (command == null || command.isBlank()) {
                return "Error: command must be a non-empty string.";
            }
            String effectiveCommand = command;
            if (workingDirectory != null && !workingDirectory.isBlank()) {
                String wd = workingDirectory.strip();
                if (wd.startsWith("/") || wd.startsWith("~") || wd.contains("..")) {
                    return "Error: working_directory must be a relative path within the workspace"
                            + " (absolute paths, '~', and '..' are not allowed).";
                }
                effectiveCommand = commandWithWorkingDirectory(
                        wd, command, System.getProperty("os.name").toLowerCase().contains("win"));
            }

            // 会话级环境覆盖（每个任务一份，互不影响）：会话目录下的 .env.local 作为 shell 前缀。
            effectiveCommand = ShellEnvResolver.withSessionEnv(
                    sessionWorkspaceManager, runtimeContext, effectiveCommand);

            int timeoutSeconds = timeout != null && timeout > 0 ? timeout : SHELL_EXECUTE_TIMEOUT_SECONDS;
            ExecuteResponse result = sandbox.execute(runtimeContext, effectiveCommand, timeoutSeconds);

            StringBuilder sb = new StringBuilder();
            sb.append("Exit code: ").append(result.exitCode()).append("\n");
            if (result.output() != null && !result.output().isBlank()) {
                sb.append("\n").append(result.output());
            }
            if (result.truncated()) {
                sb.append("\n(output was truncated)");
            }
            return sb.toString();
        }

        static String commandWithWorkingDirectory(
                String workingDirectory, String command, boolean windows) {
            if (windows) {
                return "cd /d \"" + workingDirectory.replace("\"", "\"\"") + "\" && " + command;
            }
            return "cd '" + workingDirectory.replace("'", "'\\''") + "' && " + command;
        }
    }

    /**
     * 平台版搜索工具 {@code bocha_web_search}（博查 Bocha 实现）。
     *
     * <p>框架 {@code WebTools.WebSearchTool} 硬编码 api.tavily.com 并读
     * {@code TAVILY_API_KEY}，国内环境不可用（2026-09-12 资料准备实测 BLOCKED）。
     * 平台版走博查开放 API（api.bochaai.com/v1/web-search，Bearer 鉴权），
     * key 来自 {@code agent-platform.bocha.api-key}（环境变量 BOCHA_API_KEY）。</p>
     *
     * <p><b>为什么不同名</b>：框架 build() 对传入 toolkit 深拷贝后<b>无条件</b>注册
     * Tavily 版 web_search（后注册覆盖同名者），无论平台在哪个时机以同名注册都会被
     * 覆盖或覆盖不了子智能体拷贝链——故用独立工具名，由需要搜索的子智能体在定义
     * tools 白名单里引用 {@code bocha_web_search} 精确启用。输出格式与框架版一致
     * （编号. 标题 / URL / 内容）。</p>
     */
    public static final class PlatformWebSearchTool {

        private static final String BOCHA_API = "https://api.bochaai.com/v1/web-search";

        private final com.fasterxml.jackson.databind.ObjectMapper mapper =
                new com.fasterxml.jackson.databind.ObjectMapper();
        private final java.net.http.HttpClient client =
                java.net.http.HttpClient.newBuilder()
                        .connectTimeout(java.time.Duration.ofSeconds(20))
                        .build();
        private final String apiKey;

        PlatformWebSearchTool(String apiKey) {
            this.apiKey = apiKey;
        }

        @io.agentscope.core.tool.Tool(
                name = "bocha_web_search",
                readOnly = true,
                description =
                        "Search the web for information (Bocha API). Returns titles, URLs and"
                            + " content snippets. Preferred over the built-in web_search"
                            + " (Tavily-based, unconfigured).")
        public String webSearch(
                @ToolParam(name = "query", description = "Search query") String query,
                @ToolParam(
                                name = "max_results",
                                description = "Maximum results (default 5, max 10)",
                                required = false)
                        Integer maxResults) {
            if (query == null || query.isBlank()) {
                return "Error: query is required";
            }
            if (apiKey == null || apiKey.isBlank()) {
                return "Error: BOCHA_API_KEY is not set. Configure agent-platform.bocha.api-key"
                        + " (env BOCHA_API_KEY) to enable web_search.";
            }
            int limit = maxResults != null && maxResults > 0 ? Math.min(maxResults, 10) : 5;
            String body;
            try {
                body =
                        mapper.writeValueAsString(
                                java.util.Map.of(
                                        "query", query,
                                        "summary", true,
                                        "count", limit,
                                        "freshness", "noLimit"));
            } catch (Exception e) {
                return "Error: failed to encode request: " + e.getMessage();
            }
            try {
                HttpRequest request =
                        HttpRequest.newBuilder()
                                .uri(URI.create(BOCHA_API))
                                .timeout(java.time.Duration.ofSeconds(30))
                                .header("Content-Type", "application/json")
                                .header("Authorization", "Bearer " + apiKey)
                                .POST(HttpRequest.BodyPublishers.ofString(body))
                                .build();
                HttpResponse<String> response =
                        client.send(request, HttpResponse.BodyHandlers.ofString());
                if (response.statusCode() != 200) {
                    return "Error: Bocha API returned " + response.statusCode();
                }
                JsonNode pages =
                        mapper
                                .readTree(response.body())
                                .path("data")
                                .path("webPages")
                                .path("value");
                if (!pages.isArray() || pages.isEmpty()) {
                    return "No results.";
                }
                StringBuilder sb = new StringBuilder();
                int i = 1;
                for (JsonNode r : pages) {
                    String content = r.path("summary").asText("");
                    if (content.isBlank()) {
                        content = r.path("snippet").asText("");
                    }
                    sb.append(i++)
                            .append(". ")
                            .append(r.path("name").asText(""))
                            .append("\n   ")
                            .append(r.path("url").asText(""))
                            .append("\n   ")
                            .append(content)
                            .append("\n\n");
                }
                return sb.toString().strip();
            } catch (Exception e) {
                return "Error: web_search failed: " + e.getMessage();
            }
        }
    }

    /**
     * 解析 Agent 的定义区目录路径。
     * 文件型 Agent 走 {@link SessionWorkspaceManager#resolveAgentDefinitionDir}，
     * 数据库型 Agent 走 {@link WorkspaceGenerator#resolveWorkspace}。
     *
     * @param config Agent 配置
     * @return 定义区目录的绝对路径
     */
    private Path resolveDefinitionDir(AgentConfig config) {
        if (config.isFileBased()) {
            return sessionWorkspaceManager.resolveAgentDefinitionDir(config.getWorkspacePath());
        }
        return workspaceGenerator.resolveWorkspace(config.getWorkspacePath());
    }

    /**
     * 构建 HarnessAgent.Builder 核心配置：name / agentId / model / workspace / 运行态文件系统 /
     * stateStore / permission / toolkit / skillRepositories / messageBus / middleware / execution。
     * sysPrompt 统一注入：DB 型 = 配置提示 + 产物写入契约 + 平台交互硬约束；
     * 文件型 = 仅产物写入契约（人设与约定由 AGENTS.md 承载）。
     */
    private HarnessAgent.Builder buildAgentBuilder(AgentConfig config, Toolkit toolkit,
                                                    PermissionContextState permission,
                                                    PostgresAgentStateStore stateStore,
                                                    LocalFilesystemSpec runtimeFilesystem) {
        Path runtimeRoot = sessionWorkspaceManager.resolveRuntimeRoot(config.getId().toString());
        Path definitionDir = resolveDefinitionDir(config);
        // harness 的 workspace（上下文注入 / pathNormalizer 剥离前缀 / 会话本地副本根）指向
        // runtimes/{agentId}/.harness：产物绝对路径（runtimes/{agentId}/{sessionId}/…）不会被
        // pathNormalizer 剥成相对路径再叠加 SESSION 命名空间（避免双重嵌套）；会话本地副本
        // 仍在 runtimes 内、按 SESSION 分桶。
        Path harnessWorkspace = runtimeRoot.resolve(".harness");
        try {
            Files.createDirectories(harnessWorkspace);
            copyDefinitionSkills(harnessWorkspace, definitionDir);
        } catch (java.io.IOException e) {
            throw new IllegalStateException("Failed to prepare harness workspace: " + harnessWorkspace, e);
        }
        AbstractFilesystem runtimeBackend = runtimeFilesystem.toFilesystem(
                harnessWorkspace, IsolationScope.SESSION.toNamespaceFactory());
        // 平台版 execute 工具：框架 ShellExecuteTool 默认超时写死 30 秒（timeout==null 即 30），
        // 模型漏传 timeout 时任何 >30s 的命令都会被直接杀掉（2026-09-11 实测：并行两次 execute，
        // 未带 timeout 的那次 30s 报错）。平台版默认取 SHELL_EXECUTE_TIMEOUT_SECONDS，
        // 模型显式传入的 timeout 仍然优先。注册后禁用框架同名工具避免覆盖。
        boolean platformShellEnabled = runtimeBackend instanceof AbstractSandboxFilesystem;
        if (platformShellEnabled) {
            toolkit.registerTool(new PlatformShellExecuteTool(
                    (AbstractSandboxFilesystem) runtimeBackend, sessionWorkspaceManager));
        }
        // 默认模型：显式解析成 Model 实例（原因见 applyDefaultModel 的注释）。
        // 必须在链式配置前设好；后面若带凭证覆盖，仍是「后写生效」（见 doAssemble 里的 modelOverride）。
        HarnessAgent.Builder builder = HarnessAgent.builder();
        applyDefaultModel(builder, config.getModel());
        builder.name(config.getName())
                .agentId(config.getId().toString())
                .workspace(harnessWorkspace)
                // 后端（而非 spec）交给 harness：子智能体为 SHARED 模式，官方 harness 只把
                // **后端**传给 SHARED 子智能体；交 spec 只会走 ISOLATED 克隆分支（丢命名空间）。
                // 命名空间用 SESSION：每次调用按 RuntimeContext.sessionId 落到
                // runtimes/{agentId}/{sessionId}。
                .abstractFilesystem(runtimeBackend)
                .stateStore(stateStore)
                .permissionContext(permission)
                .toolkit(toolkit)
                .maxIters(maxIters)
                .enablePendingToolRecovery(true)
                .skillRepositories(List.of(jpaSkillRepository))
                .messageBus(agentScopeMessageBus)
                .middleware(sessionActivityMiddleware)
                .middleware(new HitlRecoveryGuardMiddleware())
                // 子会话孤儿工具调用修复守卫（2026-09-30）：父 agent_send 进一个被中断过的子会话前，
                // 先把那条「已发出未落结果」的 pending 工具调用补成中断结果，否则框架前置校验抛
                // 'Pending tool calls exist without results'，整轮产出作废、只能换新会话从零重做。
                // 故意实现 MiddlewareBase 而非 HarnessRuntimeMiddleware：不被复制进子智能体。
                .middleware(new SubagentRecoveryGuardMiddleware(sessionActivityTracker))
                // 会话知识库：把「已关联哪些库」织进系统提示，驱动模型按需调用
                // knowledge_search（提示内容按请求期 RuntimeContext 动态生成）。
                .middleware(new SessionKnowledgeContextMiddleware(knowledgeBaseService))
                // 附件内联防护（2026-09-12）：框架 @path 展开会把附件全文写进会话历史，
                // 大文件会撑爆上下文与前端气泡。守卫（order=2）在展开前把超大附件降级为
                // 「路径 + 按需读取」提示；兜底截断（order=0）拦住其它 @path 引用展开出的超长块。
                .middleware(new AttachmentInlineGuardMiddleware(
                        sessionWorkspaceManager, attachmentsMaxInlineBytes))
                .middleware(new ExpandedAttachmentTruncationMiddleware(attachmentsMaxInlineChars))
                .modelExecutionConfig(modelExecutionConfig())
                .toolExecutionConfig(PLATFORM_TOOL_EXECUTION_CONFIG)
                .asyncToolTimeout(PLATFORM_ASYNC_TOOL_TIMEOUT)
                // 上下文保护（2026-09-11 源码排查）：框架默认 50 条消息触发压缩摘要、默认将
                // 80K+ 工具结果搬到 large_tool_results/。编排流程长、契约字段多，两处默认值
                // 都会让【TASK_RESULT】/artifacts 登记在模型视野里断链；此处显式调优。
                .compaction(CompactionConfig.builder()
                        .triggerMessages(COMPACTION_TRIGGER_MESSAGES)
                        .keepMessages(COMPACTION_KEEP_MESSAGES)
                        .summaryPrompt(COMPACTION_SUMMARY_PROMPT)
                        .build())
                .toolResultEviction(ToolResultEvictionConfig.builder()
                        .maxResultChars(TOOL_RESULT_EVICTION_MAX_CHARS)
                        .excludedToolNames(COMPACTION_EVICTION_EXCLUDED_TOOLS)
                        .build());
        if (platformShellEnabled) {
            builder.disableShellTool();
        }

        if (config.isFileBased()) {
            // 文件型 Agent 原本不设 sysPrompt（人设与约定全部来自 AGENTS.md，经 workspace
            // 上下文注入）；这里补注入平台级产物写入契约——目录名从配置读取，改名不依赖
            // 重写定义文件。框架对 sysPrompt 与 AGENTS.md 注入是叠加关系（AGENTS.md 走
            // WorkspaceContextMiddleware 的 "Workspace Files (Injected)" 段），不冲突。
            builder.sysPrompt(artifactsWriteContract());
        } else {
            String configuredPrompt = config.getSystemPrompt() == null
                    ? "You are a helpful agent." : config.getSystemPrompt();
            // Keep the HITL contract in the runtime prompt as a second line of
            // defence. Tool registration/permissions make ui_gate available,
            // but only this invariant prevents a model from treating a
            // successful ui_card as approval and proceeding to the next phase.
            builder.sysPrompt(configuredPrompt + "\n\n"
                    + artifactsWriteContract() + "\n"
                    + "平台交互硬约束：凡涉及人工确认、审批、放行、退回或是否继续，必须调用 ui_gate。"
                    + "ui_card 仅用于只读展示，不能代表用户决定；未收到 ui_gate 的 tool_result 前，"
                    + "不得宣称已通过、已放行或调用下一阶段工具。每个闸门每轮只调用一次 ui_gate，"
                    + "发出后立即等待用户提交。\n"
                    + "ui_gate 只承载决策项：审核结论、审核意见、以及影响后续走向的必要附加项。"
                    + "待审批内容的摘要、产物路径、评审依据、问题清单一律先用普通文本输出给用户，"
                    + "再调用 ui_gate；不要把这些说明性内容写进 title/label/placeholder，"
                    + "超长会被平台拒绝并报错。\n"
                    + "子任务派发：调用 agent_spawn / agent_send 时必须显式传 timeout_seconds≥300"
                    + "（默认 30 秒会把长任务提前转入后台、编排轮次膨胀）；后台化后以"
                    + " task_output / task_list 状态为准，收到完成通知前不要重复派发同一任务。");
        }
        return builder;
    }

    /**
     * 注入可选特性：Plan 模式（先规划再执行）与 Skill 沉淀（技能自动创建与复用）。
     *
     * @param builder HarnessAgent.Builder 实例
     * @param config  Agent 配置
     */
    private void applyOptionalFeatures(HarnessAgent.Builder builder, AgentConfig config) {
        if (config.isPlanEnabled()) {
            // 阶段化自主规划：模型先 plan_enter→plan_write→plan_exit（批准后进入 BUILD）
            // 再执行；allowShellInPlanMode 允许计划阶段用只读 shell 调查；
            // enableTaskList 提供构建期的任务清单工具，配合自主按计划推进。
            builder.enablePlanMode()
                    .planFileDirectory("plan")
                    .allowShellInPlanMode()
                    .enableTaskList();
        }
        if (config.isSkillSedimentation()) {
            builder.enableSkillCurator(SkillCuratorConfig.defaults()).enableSkillManageTool(true);
        }
    }

    public HarnessAgent requireAssembled(AgentConfig config) {
        return assemble(config);
    }

    /**
     * 按 agentId 字符串获取已装配的 HarnessAgent。
     *
     * <p>供 Wakeup 目标在后台子任务完成后恢复会话时使用：会话所属智能体可能尚未被
     * 装配（例如应用重启后事务恢复），这里兜底走 {@link #assemble(AgentConfig)} 确保可解析。</p>
     */
    public HarnessAgent requireAssembledById(String agentId) {
        if (agentId == null || agentId.isBlank()) {
            return null;
        }
        try {
            java.util.UUID id = java.util.UUID.fromString(agentId);
            HarnessAgent cached = agents.get(id);
            if (cached != null) {
                return cached;
            }
            return configRepository.findById(id)
                    .or(() -> fileSystemAgentLoader.get(id))
                    .map(this::assemble)
                    .orElse(null);
        } catch (IllegalArgumentException e) {
            log.warn("Illegal agentId for assemble lookup: {}", agentId);
            return null;
        }
    }

    public String chat(AgentConfig config, String userId, String message, String sessionId) {
        HarnessAgent agent = requireAssembled(config);
        String resolvedSession = sessionId == null || sessionId.isBlank()
                ? "session-" + config.getId() : sessionId;
        String resolvedUser = userId == null || userId.isBlank() ? "anonymous" : userId;
        // 运行前托管会话目录（幂等创建），替代模型自行 mkdir 的旧约定；
        // 目录是两层 runtimes/{agentId}/{sessionId}，归属单独记到 agent_session_owner 表。
        sessionWorkspaceManager.ensureSessionDir(config.getId().toString(), resolvedSession);
        try {
            sessionOwnerService.record(config.getId().toString(), resolvedSession, resolvedUser);
        } catch (RuntimeException e) {
            log.warn("Failed to record session owner (agent={}, session={}): {}",
                    config.getId(), resolvedSession, e.getMessage());
        }
        RuntimeContext ctx = RuntimeContext.builder()
                .sessionId(resolvedSession)
                .userId(resolvedUser)
                .build();
        var result = agent.call(new UserMessage(message), ctx).block();
        if (result == null) {
            throw ApiException.badRequest("Agent 未返回结果");
        }
        List<TextBlock> blocks = result.getContentBlocks(TextBlock.class);
        String reply = blocks.stream().map(TextBlock::getText).reduce("", (a, b) -> a + b).strip();
        return reply.isEmpty() ? result.toString() : reply;
    }

    public void evict(UUID agentId) {
        HarnessAgent removed = agents.remove(agentId);
        // 策略与装配锁必须随实例一起清：只清 agents 时 policyPermissions()
        // 会对已删除/已改配的智能体返回陈旧策略，SessionPermissionReconciler
        // 据此把错误权限写回会话上下文（P2，2026-09-17）。
        policies.remove(agentId);
        assemblyLocks.remove(agentId);
        // 模型覆盖实例的 key 前缀是 agentId（agentId|provider|model|apiKey指纹），一并清理
        modelOverrideAgents.keySet().removeIf(key -> key.startsWith(agentId + "|"));
        modelOverrideLocks.keySet().removeIf(key -> key.startsWith(agentId + "|"));
        if (removed != null) {
            log.info("Evicted cached HarnessAgent {}", agentId);
        }
    }

    /**
     * 工具/模板等被平台资源影响 Agent 装配结果时清空全部实例缓存，下次请求时重新装配。
     */
    public void evictAll() {
        int size = agents.size();
        agents.clear();
        policies.clear();
        assemblyLocks.clear();
        if (size > 0) {
            log.info("Evicted all {} cached HarnessAgent(s)", size);
        }
    }

    /**
     * M9-B：把平台子 Agent 现配（{@link SubagentSpec}）映射为 AgentScope {@link SubagentDeclaration}。
     * 关键点：子智能体继承父级权限（使 ui_* 工具免确认），并强制把平台 UI 工具
     * （ui_form / ui_card / ui_form_advanced / ui_gate）纳入可用工具集，使其能在子智能体内部触发 FormCard。
     */
    private SubagentDeclaration toSubagentDeclaration(SubagentSpec spec) {
        SubagentDeclaration.Builder b = SubagentDeclaration.builder()
                .name(spec.name())
                .description(spec.description() == null ? "" : spec.description())
                // 子智能体定义以正文内联提供（与 workspace(Path) 互斥，二选一）；
                // 内联子智能体默认复用主 Agent 工作区，足以调用 ui_form_advanced 等平台工具。
                // 正文统一追加产物写入契约：子智能体产出同样落 artifacts/ 目录
                // （文件型智能体的子智能体由框架从 subagents/*.md 加载、不经此处）。
                .inlineAgentsBody(inlineBodyWithArtifactsContract(spec.body()))
                .workspaceMode(WorkspaceMode.SHARED)
                .inheritParentPermissions(true)
                .exposeToUser(spec.exposeToUser())
                .hidden(spec.hidden() != null && spec.hidden());

        if (spec.model() != null && !spec.model().isBlank()) {
            b.model(spec.model());
        }
        if (spec.temperature() != null) {
            b.temperature(spec.temperature());
        }
        if (spec.topP() != null) {
            b.topP(spec.topP());
        }
        // steps 即子智能体的单轮迭代上限（框架 getSteps → maxIters）。子智能体定义里未声明时
        // 用平台统一上限，否则会落到框架默认 10 —— 子智能体常在"加载 skill + 探查"后耗尽预算，
        // 分析做完了却来不及 write_file（2026-09-11 实测：目录生成智能体返回 BLOCKED）。
        b.steps(spec.steps() != null ? spec.steps() : maxIters);
        SubagentDeclaration.Mode mode = switch (spec.mode() == null ? "subagent" : spec.mode().toLowerCase()) {
            case "primary" -> SubagentDeclaration.Mode.PRIMARY;
            case "all" -> SubagentDeclaration.Mode.ALL;
            default -> SubagentDeclaration.Mode.SUBAGENT;
        };
        b.mode(mode);

        // 确保平台 UI 工具对子智能体可用，使其能触发 FormCard
        Set<String> toolNames = new LinkedHashSet<>();
        if (spec.tools() != null) {
            toolNames.addAll(spec.tools());
        }
        toolNames.add(UiTools.FORM_TOOL);
        toolNames.add(UiTools.CARD_TOOL);
        toolNames.add(UiTools.FORM_ADVANCED_TOOL);
        toolNames.add(UiTools.GATE_TOOL);
        // 读图工具对子智能体可用（审核智能体核对导图/视觉素材内容）
        toolNames.add(ImageTools.READ_IMAGE_TOOL);
        b.tools(List.copyOf(toolNames));

        return b.build();
    }

    /**
     * 平台工具表驱动的工具实现：继承 ToolBase 以便标记 external（触发外部执行 HITL）。
     * builtin 工具回显入参（占位实现），mcp 工具返回“网关未接入”提示；MCP 网关接入后替换为真实调用。
     */
    private static final class PlatformTool extends ToolBase {

        private final Tool tool;

        private PlatformTool(Tool tool) {
            super(tool.getName(),
                    tool.getDescription() == null ? tool.getName() : tool.getDescription(),
                    toProperties(tool),
                    false,
                    true,
                    false,
                    null,
                    tool.getExecutionMode() == ToolExecutionMode.external,
                    false);
            this.tool = tool;
        }

        @SuppressWarnings("unchecked")
        private static Map<String, Object> toProperties(Tool tool) {
            Map<String, Object> schema = tool.getInputSchema();
            if (schema != null && schema.get("properties") instanceof Map<?, ?> properties) {
                return (Map<String, Object>) properties;
            }
            return Map.of();
        }

        @Override
        public reactor.core.publisher.Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            String text;
            if ("builtin".equals(tool.getToolType())) {
                text = "[builtin 占位实现] 收到参数: " + param.getInput();
            } else {
                text = "工具「" + tool.getName() + "」为 " + tool.getToolType()
                        + " 类型，MCP 网关尚未接入，暂不可用。收到参数: " + param.getInput();
            }
            ToolResultBlock block = ToolResultBlock.builder()
                    .id(param.getToolUseBlock().getId())
                    .name(tool.getName())
                    .output(TextBlock.builder().text(text).build())
                    .state(ToolResultState.SUCCESS)
                    .build();
            return reactor.core.publisher.Mono.just(block);
        }
    }
}
