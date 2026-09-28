package com.tipdm.agentplatform.service;

import com.tipdm.agentplatform.config.FileSystemAgentLoader;
import com.tipdm.agentplatform.domain.AgentConfig;
import com.tipdm.agentplatform.domain.AgentStatus;
import com.tipdm.agentplatform.domain.Subagent;
import com.tipdm.agentplatform.domain.Skill;
import com.tipdm.agentplatform.domain.Tool;
import com.tipdm.agentplatform.repository.AgentConfigRepository;
import com.tipdm.agentplatform.repository.SkillRepository;
import com.tipdm.agentplatform.repository.ToolRepository;
import com.tipdm.agentplatform.web.dto.AgentDtos.AgentConfigRequest;
import com.tipdm.agentplatform.web.dto.AgentDtos.AgentConfigResponse;
import com.tipdm.agentplatform.web.dto.AgentDtos.AssembleResponse;
import com.tipdm.agentplatform.web.dto.AgentDtos.FileDefinition;
import com.tipdm.agentplatform.web.dto.AgentDtos.SubagentInline;
import com.tipdm.agentplatform.web.dto.CommonDtos.PageResponse;
import com.tipdm.agentplatform.web.error.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import com.tipdm.agentplatform.web.dto.TagDtos.TagView;

@Service
public class AgentConfigService {

    private static final Logger log = LoggerFactory.getLogger(AgentConfigService.class);

    /** 文件驱动 Agent 的写操作统一拒绝文案（管理端只读，真相源在工作区文件）。 */
    private static final String FILE_BASED_READONLY_MESSAGE =
            "该智能体由工作区文件定义（文件驱动），管理端不支持修改；"
                    + "请直接编辑其定义目录下的 AGENTS.md / skills / subagents 后重启生效。";

    private final AgentConfigRepository repository;
    private final SkillRepository skillRepository;
    private final ToolRepository toolRepository;
    private final WorkspaceGenerator workspaceGenerator;
    private final AgentAssemblyService assemblyService;
    private final AguiRegistryManager aguiRegistryManager;
    private final FileSystemAgentLoader fileSystemAgentLoader;
    private final SessionWorkspaceManager sessionWorkspaceManager;
    private final TagService tagService;


    public AgentConfigService(
            AgentConfigRepository repository,
            SkillRepository skillRepository,
            ToolRepository toolRepository,
            WorkspaceGenerator workspaceGenerator,
            AgentAssemblyService assemblyService,
            AguiRegistryManager aguiRegistryManager,
            FileSystemAgentLoader fileSystemAgentLoader,
            SessionWorkspaceManager sessionWorkspaceManager,
            TagService tagService) {
        this.repository = repository;
        this.skillRepository = skillRepository;
        this.toolRepository = toolRepository;
        this.workspaceGenerator = workspaceGenerator;
        this.assemblyService = assemblyService;
        this.aguiRegistryManager = aguiRegistryManager;
        this.fileSystemAgentLoader = fileSystemAgentLoader;
        this.sessionWorkspaceManager = sessionWorkspaceManager;
        this.tagService = tagService;
    }

    // 在 AgentConfigService 中修改 list 方法
    public PageResponse<AgentConfigResponse> list(String search, UUID tag, int page, int size) {
        Pageable pageable = PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100));
        List<AgentConfig> pagedContent;
        int total;

        if (tag != null) {
            // 按标签筛选：关联表里只有数据库 Agent，文件驱动 Agent 按 frontmatter 标签名匹配。
            // 筛选态需要全量匹配后再手动分页（标签命中集与普通分页窗口不一致）。
            List<AgentConfig> matched = new ArrayList<>();
            Set<UUID> taggedIds = tagService.agentIdsByTag(tag);
            if (!taggedIds.isEmpty()) {
                repository.findAllById(taggedIds).stream()
                        .filter(c -> matchesSearch(c, search))
                        .forEach(matched::add);
            }
            String tagName = tagService.tagName(tag);
            if (tagName != null) {
                fileSystemAgentLoader.getAll().stream()
                        .filter(c -> matchesSearch(c, search))
                        .filter(c -> c.getFileTagNames() != null
                                && c.getFileTagNames().stream()
                                        .anyMatch(n -> n.equalsIgnoreCase(tagName)))
                        .forEach(matched::add);
            }
            // 统一按更新时间倒序，保证筛选结果顺序稳定
            matched.sort(java.util.Comparator.comparing(
                    AgentConfig::getUpdatedAt,
                    java.util.Comparator.nullsLast(java.util.Comparator.reverseOrder())));
            total = matched.size();
            int start = Math.min(Math.max(page, 0) * Math.max(size, 1), matched.size());
            int end = Math.min(start + Math.max(size, 1), matched.size());
            pagedContent = matched.subList(start, end);
        } else {
            // 1. 数据库分页查询
            Page<AgentConfig> dbResult = StringUtils.hasText(search)
                    ? repository.findByNameContainingIgnoreCase(search.trim(), pageable)
                    : repository.findAll(pageable);
            List<AgentConfig> dbList = dbResult.getContent();

            // 2. 获取所有文件 Agent（内存）
            List<AgentConfig> fileList = fileSystemAgentLoader.getAll();
            // 搜索过滤（按名称）
            if (StringUtils.hasText(search)) {
                fileList = fileList.stream()
                        .filter(c -> c.getName().toLowerCase().contains(search.trim().toLowerCase()))
                        .toList();
            }

            // 3. 合并：数据库 + 文件
            List<AgentConfig> merged = new ArrayList<>(dbList);
            merged.addAll(fileList);

            // 4. 重新分页（因为文件 Agent 不在数据库 Page 内）
            total = (int) (dbResult.getTotalElements() + fileList.size());
            int start = Math.min(page * size, merged.size());
            int end = Math.min(start + size, merged.size());
            pagedContent = merged.subList(start, end);
        }

        // 5. 批量拼标签（一次查关联表，避免 N+1）
        Map<UUID, List<TagView>> tagsByAgent = tagService.tagsByAgentIds(
                pagedContent.stream().map(AgentConfig::getId).toList());

        return new PageResponse<>(
                pagedContent.stream().map(c -> toResponse(c, tagsByAgent)).toList(),
                page,
                size,
                total,
                (int) Math.ceil((double) total / size)
        );
    }

    /** 名称搜索匹配（与无标签路径的 contains 口径一致）；无搜索词恒真。 */
    private static boolean matchesSearch(AgentConfig config, String search) {
        if (!StringUtils.hasText(search)) {
            return true;
        }
        return config.getName() != null
                && config.getName().toLowerCase().contains(search.trim().toLowerCase());
    }

    /**
     * 详情：数据库 Agent 与文件驱动 Agent 都可解析。
     *
     * <p>文件驱动 Agent 没有数据库配置行，此前这里只查库 → 404，而前端编辑页
     * 没有 .catch，把「加载失败」渲染成了一张空表单（用户会以为配置被清空了）。
     * 改为复用 {@link #requireConfigEntity(UUID)} 的文件兜底，并附带定义区快照，
     * 让只读视图能如实呈现「这个智能体现在是什么样」。</p>
     */
    public AgentConfigResponse get(UUID id) {
        AgentConfig config = requireConfigEntity(id);
        return toResponse(config, config.isFileBased() ? readFileDefinition(config) : null);
    }

    @Transactional
    public AgentConfigResponse create(AgentConfigRequest request) {
        AgentConfig config = new AgentConfig();
        apply(config, request);
        repository.save(config);
        regenerateWorkspace(config);
        // 新增同步
        aguiRegistryManager.register(config);
        if (request.tagIds() != null) {
            tagService.setAgentTags(config.getId(), request.tagIds());
        }
        return toResponse(config);
    }

    @Transactional
    public AgentConfigResponse update(UUID id, AgentConfigRequest request) {
        AgentConfig config = requireEditable(id);
        // 清除本地缓存
        assemblyService.evict(id);
        apply(config, request);
        repository.save(config);
        regenerateWorkspace(config);
        // 刷新 AG-UI 注册
        aguiRegistryManager.refresh(config);
        // 标签全量替换（null = 本次不碰；空数组 = 清空）
        if (request.tagIds() != null) {
            tagService.setAgentTags(config.getId(), request.tagIds());
        }
        return toResponse(config);
    }

    @Transactional
    public AgentConfigResponse updateStatus(UUID id, AgentStatus status) {
        AgentConfig config = requireEditable(id);
        config.setStatus(status);
        repository.save(config);
        // 【修复】必须清除旧缓存
        assemblyService.evict(id);
        // 状态变更后同步注册表
        aguiRegistryManager.refresh(config);
        return toResponse(config);
    }

    @Transactional
    public void delete(UUID id) {
        AgentConfig config = requireEditable(id);
        // 先注销 AG-UI
        aguiRegistryManager.unregister(id);
        assemblyService.evict(id);
        repository.delete(config);
        try {
            java.nio.file.Path dir = workspaceGenerator.resolveWorkspace(config.getWorkspacePath());
            if (java.nio.file.Files.exists(dir)) {
                try (java.util.stream.Stream<java.nio.file.Path> walk = java.nio.file.Files.walk(dir)) {
                    for (java.nio.file.Path p : walk.sorted(java.util.Comparator.reverseOrder()).toList()) {
                        java.nio.file.Files.deleteIfExists(p);
                    }
                }
            }
        } catch (java.io.IOException e) {
            // 工作区残留不影响删除
        }
        // 联动清理运行态产物（runtimes/{agentId}，含全部用户会话目录）
        sessionWorkspaceManager.deleteRuntimeRoot(config.getId().toString());
    }

    public AssembleResponse assemble(UUID id) {
        AgentConfig config = requireConfig(id);
        io.agentscope.harness.agent.HarnessAgent agent = assemblyService.requireAssembled(config);
        List<Tool> tools = config.getToolIds().isEmpty() ? List.of() : toolRepository.findAllById(config.getToolIds());
        List<Skill> skills = config.getSkillIds().isEmpty()
                ? List.of() : skillRepository.findAllById(config.getSkillIds());
        return new AssembleResponse(
                config.getId(),
                config.getName(),
                config.getModel(),
                config.getWorkspacePath(),
                tools.stream().map(Tool::getName).toList(),
                (config.getInlineSubagents() == null ? List.<Subagent>of() : config.getInlineSubagents())
                        .stream().map(Subagent::name).toList(),
                skills.stream().map(Skill::getName).toList(),
                "postgres");
    }

    /**
     * 解析运行时接口（会话列表 / 转录 / 清理）使用的配置：数据库 Agent 优先，
     * 其次文件型 Agent（workspace/agents 目录声明，内存缓存）。
     *
     * <p>运行时端点需要同时服务两类智能体——文件型 Agent 由 AG-UI 路径持久化会话，
     * 管理端只读接口若只能解析数据库配置，会对文件型 Agent 返回 404，
     * 导致 Space 对话刷新后无法恢复历史。</p>
     */
    public AgentConfig requireConfigEntity(UUID id) {
        return repository.findById(id)
                .or(() -> fileSystemAgentLoader.get(id))
                .orElseThrow(() -> ApiException.notFound("Agent 配置不存在: " + id));
    }

    /**
     * 重建工作区定义文件。子 Agent 现配存数据库（agent_configs.inline_subagents，随 apply 落库），
     * 工作区只重建 AGENTS.md / skills/。
     */
    private void regenerateWorkspace(AgentConfig config) {
        List<Skill> skills = config.getSkillIds().isEmpty()
                ? List.of() : skillRepository.findAllById(config.getSkillIds());
        List<Tool> tools = config.getToolIds().isEmpty() ? List.of() : toolRepository.findAllById(config.getToolIds());
        workspaceGenerator.generate(config, skills, tools);
        repository.save(config);
    }

    private AgentConfig requireConfig(UUID id) {
        return repository.findById(id).orElseThrow(() -> ApiException.notFound("Agent 配置不存在: " + id));
    }

    /**
     * 解析「可编辑」配置：只有数据库 Agent 可写。
     *
     * <p>文件驱动 Agent 的真相源是 workspace/agents/{目录名}/ 下的定义文件，数据库里
     * 没有它的行——若放行写操作，要么 404，要么在 agents/{uuid}/ 下凭空生成一份与定义区
     * 并存的副本，两个源同时"生效"，是最难排查的一类脏数据（{@link WorkspaceGenerator}
     * 按 id 建目录，而文件型的 id 是目录名哈希，二者并非同一目录）。因此这里显式拒绝，
     * 并把"去哪里改"写进错误文案。</p>
     */
    private AgentConfig requireEditable(UUID id) {
        AgentConfig config = repository.findById(id).orElse(null);
        if (config == null) {
            if (fileSystemAgentLoader.get(id).isPresent()) {
                throw ApiException.conflict(FILE_BASED_READONLY_MESSAGE);
            }
            throw ApiException.notFound("Agent 配置不存在: " + id);
        }
        if (config.isFileBased()) {
            throw ApiException.conflict(FILE_BASED_READONLY_MESSAGE);
        }
        return config;
    }

    /**
     * 读取文件驱动 Agent 的定义区快照（AGENTS.md 字节数/修改时间 + skills/subagents 计数）。
     * 仅供详情接口的只读展示；目录缺失或读取失败返回 null，不阻塞详情。
     */
    private FileDefinition readFileDefinition(AgentConfig config) {
        if (config.getWorkspacePath() == null || config.getWorkspacePath().isBlank()) {
            return null;
        }
        try {
            Path dir = workspaceGenerator.resolveWorkspace(config.getWorkspacePath());
            Path agentsMd = dir.resolve("AGENTS.md");
            boolean hasAgentsMd = Files.isRegularFile(agentsMd);
            return new FileDefinition(
                    config.getWorkspacePath(),
                    hasAgentsMd ? Files.size(agentsMd) : 0L,
                    hasAgentsMd ? Files.getLastModifiedTime(agentsMd).toInstant() : null,
                    countSubdirectories(dir.resolve("skills")),
                    countMarkdownFiles(dir.resolve("subagents")));
        } catch (IOException | ApiException e) {
            log.warn("Failed to read file-agent definition for {}: {}", config.getName(), e.getMessage());
            return null;
        }
    }

    private static int countSubdirectories(Path dir) throws IOException {
        if (!Files.isDirectory(dir)) {
            return 0;
        }
        try (var stream = Files.list(dir)) {
            return (int) stream.filter(Files::isDirectory).count();
        }
    }

    private static int countMarkdownFiles(Path dir) throws IOException {
        if (!Files.isDirectory(dir)) {
            return 0;
        }
        try (var stream = Files.list(dir)) {
            return (int) stream
                    .filter(Files::isRegularFile)
                    .filter(p -> p.getFileName().toString().toLowerCase().endsWith(".md"))
                    .count();
        }
    }

    private void apply(AgentConfig config, AgentConfigRequest request) {
        config.setName(request.name().trim());
        config.setDescription(request.description());
        config.setSystemPrompt(request.systemPrompt());
        config.setModel(request.model().trim());
        config.setStatus(request.status() == null ? AgentStatus.draft : request.status());
        config.setSkillIds(request.skillIds());
        config.setToolIds(request.toolIds());
        // 子 Agent 模板链路已下线（V46），现配一律走 subagents（inline_subagents 列）。
        // 子 Agent 现配：数据库存储（inline_subagents JSONB），不再落盘 .md 文件。
        config.setInlineSubagents(request.subagents() == null ? List.of()
                : request.subagents().stream()
                        .map(s -> new Subagent(
                                s.name(), s.description(), s.prompt(), s.model(), s.tools(), s.steps()))
                        .toList());
        config.setLaunchTemplates(request.launchTemplates());
        config.setPlanEnabled(request.planEnabled());
        config.setSkillSedimentation(request.skillSedimentation());
        config.setWelcomeForm(request.welcomeForm());
        config.setForm(request.form());
        config.setFormTrigger(request.formTrigger());
    }

    private AgentConfigResponse toResponse(AgentConfig config) {
        return toResponse(config, null,
                tagService.tagsByAgentIds(List.of(config.getId())));
    }

    /** 列表路径：标签由调用方批量查出，避免逐行 N+1。 */
    private AgentConfigResponse toResponse(AgentConfig config, Map<UUID, List<TagView>> tagsByAgent) {
        return toResponse(config, null, tagsByAgent);
    }

    /** @param definition 文件驱动 Agent 的定义区快照；数据库 Agent 传 null。 */
    private AgentConfigResponse toResponse(AgentConfig config, FileDefinition definition) {
        return toResponse(config, definition,
                tagService.tagsByAgentIds(List.of(config.getId())));
    }

    private AgentConfigResponse toResponse(AgentConfig config, FileDefinition definition,
                                           Map<UUID, List<TagView>> tagsByAgent) {
        // 子 Agent 现配从数据库回显（inline_subagents → DTO）
        List<SubagentInline> subagents = config.getInlineSubagents() == null ? List.of()
                : config.getInlineSubagents().stream()
                        .map(s -> new SubagentInline(
                                s.name(), s.description(), s.prompt(), s.model(),
                                s.tools() == null || s.tools().isEmpty() ? null : s.tools(), s.steps()))
                        .toList();
        // 标签：数据库 Agent 走关联表；文件驱动 Agent 的标签名真相源是 AGENTS.md frontmatter，
        // 按名与平台标签池匹配（忽略大小写，未知/已删标签名静默跳过）。
        List<TagView> tags = config.isFileBased()
                ? resolveFileTags(config)
                : tagsByAgent.getOrDefault(config.getId(), List.of());
        return new AgentConfigResponse(
                config.getId(),
                config.getName(),
                config.getDescription(),
                config.getSystemPrompt(),
                config.getModel(),
                config.getStatus(),
                config.getSkillIds(),
                config.getToolIds(),
                subagents,
                config.getLaunchTemplates(),
                config.isPlanEnabled(),
                config.isSkillSedimentation(),
                config.getWorkspacePath(),
                config.isFileBased(),
                definition,
                config.getWelcomeForm(),
                config.getForm(),
                config.getFormTrigger(),
                tags,
                config.getCreatedAt(),
                config.getUpdatedAt());
    }

    /** 文件驱动 Agent 的标签解析：frontmatter 名单 → 平台标签池匹配（含停用标签，保持展示一致）。 */
    private List<TagView> resolveFileTags(AgentConfig config) {
        List<String> names = config.getFileTagNames();
        if (names == null || names.isEmpty()) {
            return List.of();
        }
        return tagService.findViewsByNames(names);
    }
}
